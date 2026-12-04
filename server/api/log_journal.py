import asyncio
import json
import logging
import queue
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

import config
from database import logs
from script_log import source


CATEGORIES = {
    'api': 'API',
    'submit': 'Submit Loop',
    'validators': 'Validators',
    'protocols': 'Protocols',
    'database': 'Database',
}
BATCH_SIZE = 128
CLEANUP_INTERVAL = 15
QUEUE_SIZE = 4096
WARNING_RESERVE = 512
SPOOL_NAME = re.compile(r'log-(\d{20})-[a-f0-9]{32}\.json')
logger = logging.getLogger('culhwch.database')
buffer_logger = logging.getLogger('culhwch.database.buffer')


def record_source(record):
    script_source = source.get()
    if record.name == 'culhwch.script' and script_source is not None:
        return script_source
    category = record.name.removeprefix('culhwch.').split('.', 1)[0]
    return (category if category in CATEGORIES else 'api'), record.module


def clean_text(text, limit):
    text = text.replace('\0', '�').encode('utf-8', 'replace').decode('utf-8')
    return text if len(text) <= limit else text[:limit] + '…'


class ConsoleFormatter(logging.Formatter):
    converter = time.gmtime

    def format(self, record):
        category, record.source = record_source(record)
        record.category_label = CATEGORIES[category]
        return super().format(record)


class LogJournal(logging.Handler):
    def __init__(self, spool: Path):
        super().__init__(logging.INFO)
        self._queue = queue.Queue(maxsize=QUEUE_SIZE)
        self._dropped = 0
        self._spool_lock = asyncio.Lock()
        self._spool = spool
        self._has_spool = spool.is_dir()
        self._max_bytes = config.LOG_DEFAULT_MIB * logs.MIB
        self._stopping = False

    def emit(self, record):
        if record.name == buffer_logger.name or not record.name.startswith(('culhwch.', 'aiohttp.server')):
            return
        try:
            if record.levelno < logging.WARNING and self._queue.qsize() >= QUEUE_SIZE - WARNING_RESERVE:
                raise queue.Full
            category, component = record_source(record)
            entry = {
                'event_id': str(uuid4()),
                'created_at': datetime.fromtimestamp(record.created, timezone.utc).isoformat(),
                'category': category,
                'level': record.levelname,
                'source': clean_text(component, 1024),
                'message': clean_text(record.getMessage(), 4096),
                'traceback': clean_text(self.formatter.formatException(record.exc_info), 32768)
                if record.exc_info and record.exc_info[0] else None
            }
            self._queue.put_nowait(entry)
        except queue.Full:
            self._dropped += 1
        except Exception:
            self.handleError(record)

    def _take_batch(self):
        batch = []
        for _ in range(BATCH_SIZE):
            try:
                batch.append(self._queue.get_nowait())
            except queue.Empty:
                break
        return batch

    def _spool_files(self):
        return sorted(path for path in self._spool.glob('log-*.json') if SPOOL_NAME.fullmatch(path.name))

    def _write_spool(self, batch):
        self._spool.mkdir(parents=True, exist_ok=True)
        path = self._spool / f'log-{time.time_ns():020d}-{uuid4().hex}.json'
        temporary = path.with_suffix('.tmp')
        try:
            temporary.write_text(json.dumps(batch, ensure_ascii=False), encoding='utf-8')
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)

        sizes = [(item, item.stat().st_size) for item in self._spool_files()]
        total = sum(size for _, size in sizes)
        for item, size in sizes:
            if total <= self._max_bytes:
                break
            item.unlink(missing_ok=True)
            total -= size

    def _read_spool(self):
        for path in self._spool_files():
            try:
                batch = json.loads(path.read_text(encoding='utf-8'))
                if not isinstance(batch, list):
                    raise ValueError('Expected a log batch')
                return path, batch
            except FileNotFoundError:
                continue
            except ValueError:
                logger.exception('Could not read log buffer file %s', path.name)
                path.unlink(missing_ok=True)
        return None, []

    async def _save_spool(self, batch):
        if batch:
            try:
                await self._spool_io(self._write_spool, batch)
                self._has_spool = True
            except OSError:
                buffer_logger.exception('Could not save the local log buffer')

    async def _spool_io(self, operation, *args):
        async with self._spool_lock:
            return await asyncio.to_thread(operation, *args)

    def _report_dropped(self):
        with self.lock:
            dropped, self._dropped = self._dropped, 0
        if dropped:
            logger.warning('%d log events went only to the console because the queue filled up', dropped)

    async def run(self, pool):
        next_cleanup = 0
        failed = False
        while not self._stopping:
            batch = []
            try:
                spool_path, replay = None, []
                if self._has_spool:
                    try:
                        spool_path, replay = await self._spool_io(self._read_spool)
                    except OSError:
                        buffer_logger.exception('Could not read the local log buffer')
                    self._has_spool = spool_path is not None
                if not replay:
                    batch = self._take_batch()
                entries = replay + batch
                if entries:
                    await asyncio.wait_for(logs.store_logs(pool, entries), timeout=5)
                    batch = []
                if spool_path is not None:
                    try:
                        await asyncio.to_thread(spool_path.unlink, missing_ok=True)
                    except OSError:
                        self._has_spool = False
                        buffer_logger.exception('Could not remove a replayed log batch')

                now = time.monotonic()
                if now >= next_cleanup:
                    self._max_bytes, more = await asyncio.wait_for(logs.prune_logs(pool), timeout=5)
                    next_cleanup = now + (0.25 if more else CLEANUP_INTERVAL)
                    self._report_dropped()
                if failed:
                    logger.info('Log storage recovered')
                    failed = False
                if not entries:
                    await asyncio.sleep(0.25)
            except Exception:
                if not failed:
                    logger.exception('Could not write log history. Using the local buffer')
                    failed = True
                await self._save_spool(batch + self._take_batch())
                await asyncio.sleep(1)

    def _discard_spool(self, cutoff_ns):
        for path in self._spool_files():
            if int(path.name.split('-')[1]) <= cutoff_ns:
                path.unlink(missing_ok=True)

    async def clear(self, pool):
        cutoff_ns = time.time_ns()
        await logs.clear_logs(pool, datetime.fromtimestamp(cutoff_ns / 1e9, timezone.utc))
        try:
            await self._spool_io(self._discard_spool, cutoff_ns)
        except OSError:
            buffer_logger.exception('Could not remove old files from the local log buffer')

    async def stop(self, task):
        self._stopping = True
        if task is not None:
            await task
        while batch := self._take_batch():
            await self._save_spool(batch)


def configure_logging(journal):
    console = logging.StreamHandler(sys.stdout)
    console.setFormatter(ConsoleFormatter(
        '[%(asctime)s.%(msecs)03dZ] %(levelname)-8s %(category_label)s %(source)s  %(message)s',
        '%Y-%m-%dT%H:%M:%S'
    ))
    journal.setFormatter(logging.Formatter())
    logging.basicConfig(level=logging.INFO, handlers=[console, journal], force=True)
