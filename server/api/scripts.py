import asyncio
import hashlib
import logging
import sys
from collections.abc import Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from threading import Lock
from uuid import uuid4
from weakref import finalize

from database import database
from exceptions import InvalidScriptParameters
from models import Settings
from script_log import log, script_context
from script_params import EmptyParams, ParamValue, ParameterValueError, ScriptParams


logger = logging.getLogger('culhwch.api')
ENTRY_POINTS = {'protocol': 'submit_flags', 'validator': 'validate_flags'}
SCAN_INTERVAL = 3


@dataclass(frozen=True)
class Script:
    content_hash: str
    params: tuple[str, ...]
    handler: Callable
    params_type: type[ScriptParams]


@dataclass(frozen=True)
class ConfiguredScript:
    name: str
    script: Script | None
    params: dict[str, ParamValue]
    params_error: str | None = None

    @classmethod
    def from_raw(cls, name: str, script: Script | None, values: dict[str, str | None]) -> 'ConfiguredScript':
        if script is None:
            return cls(name, None, {})
        try:
            return cls(name, script, script.params_type.parse(values))
        except ParameterValueError as exc:
            return cls(name, script, {}, str(exc))

    def config_for_call(self) -> ScriptParams:
        if self.script is None:
            raise RuntimeError(f'{self.name} is unavailable')
        if self.params_error is not None:
            raise ParameterValueError(self.params_error)
        return self.script.params_type(**self.params)


@dataclass(frozen=True)
class RuntimeSettings:
    settings: Settings
    protocol: ConfiguredScript | None
    validators: tuple[ConfiguredScript, ...]

    def log_param_errors(self) -> list[str]:
        configured_scripts = [('protocols', self.protocol)]
        configured_scripts.extend(('validators', validator) for validator in self.validators)
        errors = []
        for category, configured in configured_scripts:
            if configured is None or configured.params_error is None:
                continue
            with script_context(category, configured.name, configured.script.content_hash):
                log.error('Invalid script settings: %s', configured.params_error)
            errors.append(f'{configured.name}: {configured.params_error}')
        return errors


def load_script(kind: str, path: Path, source: bytes, content_hash: str) -> Script:
    module_name = f'{kind}s._{uuid4().hex}'
    module = module_from_spec(spec_from_file_location(module_name, path))
    sys.modules[module_name] = module
    try:
        exec(compile(source, str(path), 'exec', dont_inherit=True), module.__dict__)
        handler = getattr(module, ENTRY_POINTS[kind], None)
        if not callable(handler):
            raise TypeError(f'{path.name} must define {ENTRY_POINTS[kind]}')
        params_type = getattr(module, 'Params', EmptyParams)
        if not isinstance(params_type, type) or not issubclass(params_type, ScriptParams):
            params_type = EmptyParams
        params = params_type.parameter_names()
    except BaseException:
        sys.modules.pop(module_name, None)
        raise

    script = Script(content_hash, params, handler, params_type)
    # Keep module identity available until the last in-flight caller releases this version.
    finalize(script, sys.modules.pop, module_name, None)
    return script


class ScriptRegistry:
    def __init__(self, pool, root: Path):
        self._pool = pool
        self._root = root
        self._scripts = {kind: {} for kind in ENTRY_POINTS}
        self._failed_hashes = {kind: {} for kind in ENTRY_POINTS}
        self._filenames = None
        self._update_lock = asyncio.Lock()
        self._snapshot_lock = Lock()
        self._snapshot: RuntimeSettings

    @property
    def snapshot(self) -> RuntimeSettings:
        with self._snapshot_lock:
            return self._snapshot

    def _publish(self, snapshot: RuntimeSettings):
        with self._snapshot_lock:
            self._snapshot = snapshot

    def _scan(self):
        scripts = {}
        filenames = {}
        for kind in ENTRY_POINTS:
            directory = self._root / f'{kind}s'
            paths = {
                path.name: path for path in directory.iterdir()
                if path.suffix == '.py' and path.is_file()
            }

            filenames[kind] = set(paths)
            current = self._scripts[kind]
            updated = {name: current[name] for name in paths if name in current}
            failures = self._failed_hashes[kind]
            for name in failures.keys() - paths.keys():
                del failures[name]

            for name, path in paths.items():
                try:
                    source = path.read_bytes()
                except FileNotFoundError:
                    continue
                except OSError:
                    with script_context(f'{kind}s', name):
                        log.exception('Could not read script')
                    continue

                content_hash = hashlib.sha256(source).hexdigest()
                if content_hash == failures.get(name):
                    continue
                failures.pop(name, None)
                if name in current and content_hash == current[name].content_hash:
                    continue

                with script_context(f'{kind}s', name, content_hash):
                    try:
                        updated[name] = load_script(kind, path, source, content_hash)
                    except (Exception, SystemExit):
                        failures[name] = content_hash
                        log.exception('Could not load script')

            scripts[kind] = updated

        return scripts, filenames

    async def _read_settings(self, conn, scripts) -> RuntimeSettings:
        settings = await database.get_settings(conn)
        protocol = None
        if settings.system_protocol_id:
            protocol_name = await conn.fetchval(
                'select protocol_name from t_protocols where protocol_id = $1;',
                settings.system_protocol_id
            )
            if protocol_name:
                params = await database.get_protocols_params(conn, settings.system_protocol_id)
                protocol = ConfiguredScript.from_raw(
                    protocol_name, scripts['protocol'].get(protocol_name),
                    {param.protocol_param_name: param.protocol_param_value for param in params}
                )

        validators = await database.get_active_validators(conn)
        return RuntimeSettings(settings, protocol, tuple(
            ConfiguredScript.from_raw(v.validator_name, scripts['validator'].get(v.validator_name), v.validator_params)
            for v in validators
        ))

    async def refresh(self):
        async with self._update_lock:
            scripts, filenames = await asyncio.to_thread(self._scan)
            if filenames == self._filenames and scripts == self._scripts:
                return

            changed_scripts = []
            async with self._pool.acquire() as conn, conn.transaction():
                for kind, names in filenames.items():
                    changed = {
                        name: script for name, script in scripts[kind].items()
                        if self._scripts[kind].get(name) is not script
                    }
                    if changed or self._filenames is None or names != self._filenames[kind]:
                        await database.sync_scripts(conn, kind, names, changed)
                    changed_scripts.extend((f'{kind}s', name, script.content_hash) for name, script in changed.items())
                snapshot = await self._read_settings(conn, scripts)

            self._scripts = scripts
            self._filenames = filenames
            self._publish(snapshot)
            snapshot.log_param_errors()
            for category, name, content_hash in changed_scripts:
                with script_context(category, name, content_hash):
                    log.info('Script loaded')

    @asynccontextmanager
    async def update_settings(self):
        async with self._update_lock:
            async with self._pool.acquire() as conn, conn.transaction():
                yield conn
                snapshot = await self._read_settings(conn, self._scripts)
                errors = snapshot.log_param_errors()
                if errors:
                    raise InvalidScriptParameters('. '.join(errors))
            self._publish(snapshot)

    async def watch(self):
        while True:
            await asyncio.sleep(SCAN_INTERVAL)
            try:
                await self.refresh()
            except Exception:
                logger.exception('Could not refresh scripts')
