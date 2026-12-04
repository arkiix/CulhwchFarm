import asyncio
import logging
import os
import tempfile
import threading
from contextlib import suppress
from pathlib import Path

import asyncpg
import psycopg2
from aiohttp import web
from aiohttp.abc import AbstractAccessLogger

import submit_loop
from routes import ROUTES
from database import database
from log_journal import LogJournal, configure_logging
from middlewares.auth_middleware import auth_middleware
from middlewares.error_middleware import error_middleware
from scripts import ScriptRegistry


logger = logging.getLogger('culhwch.api')
submit_logger = logging.getLogger('culhwch.submit')
database_logger = logging.getLogger('culhwch.database')


class AccessLogger(AbstractAccessLogger):
    def log(self, request, response, elapsed):
        if request.path not in ('/api/healthcheck', '/api/logs') and response.status < 500:
            self.logger.info('%s %s → %s (%.0f ms)', request.method, request.path, response.status, elapsed * 1000)


def log_async_exception(loop, context):
    logger.error(context['message'], exc_info=context.get('exception'))


def log_thread_exception(args):
    if args.exc_type is not SystemExit:
        if isinstance(args.exc_value, psycopg2.Error):
            log = database_logger
        else:
            log = submit_logger if args.thread and args.thread.name == 'submit-loop' else logger
        log.error('Worker thread stopped', exc_info=(args.exc_type, args.exc_value, args.exc_traceback))


async def manage_services(app: web.Application):
    journal = app['log_journal']
    pool, writer = None, None
    try:
        pool = await database.create_pool()
        writer = asyncio.create_task(journal.run(pool))
        registry = ScriptRegistry(pool, Path(__file__).parent)
        await registry.refresh()
        app['pool'] = pool
        app['script_registry'] = registry
        watcher = asyncio.create_task(registry.watch())
        try:
            yield
        finally:
            watcher.cancel()
            with suppress(asyncio.CancelledError):
                await watcher
    finally:
        try:
            await journal.stop(writer)
        finally:
            if pool is not None:
                await pool.close()


async def start(app: web.Application) -> web.AppRunner:
    app.cleanup_ctx.append(manage_services)
    runner = web.AppRunner(app, access_log=logger, access_log_class=AccessLogger)
    await runner.setup()

    site = web.TCPSite(runner, host='0.0.0.0', port=3000)
    await site.start()
    logger.info('CulhwchFarm API started')
    return runner


if __name__ == '__main__':
    spool = Path(os.getenv('LOG_SPOOL_DIR', str(Path(tempfile.gettempdir()) / 'culhwch-log-buffer')))
    journal = LogJournal(spool)
    configure_logging(journal)

    app = web.Application(middlewares=[error_middleware, auth_middleware])
    app.add_routes(ROUTES)
    app['log_journal'] = journal

    loop = asyncio.new_event_loop()
    loop.set_exception_handler(log_async_exception)
    threading.excepthook = log_thread_exception

    runner = None
    try:
        runner = loop.run_until_complete(start(app))
        threading.Thread(
            name='submit-loop', target=submit_loop.run_loop, args=(app['script_registry'],), daemon=True
        ).start()
        loop.run_forever()
    except Exception as exc:
        log = database_logger if isinstance(exc, (asyncpg.PostgresError, asyncpg.InterfaceError)) else logger
        log.exception('API stopped unexpectedly')
        loop.run_until_complete(journal.stop(None))
        raise SystemExit(1)
    finally:
        if runner is not None:
            loop.run_until_complete(runner.cleanup())
