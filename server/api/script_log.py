import logging
from contextlib import contextmanager
from contextvars import ContextVar


log = logging.getLogger('culhwch.script')
source = ContextVar('script_log_source', default=None)


@contextmanager
def script_context(category, filename, content_hash=None):
    name = f'{filename}@{content_hash[:8]}' if content_hash else filename
    token = source.set((category, name))
    try:
        yield
    finally:
        source.reset(token)
