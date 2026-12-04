from aiohttp import web

from database import logs
from log_journal import CATEGORIES


LEVELS = ('INFO', 'WARNING', 'ERROR', 'CRITICAL')


def parse_cursor(query, name):
    value = query.get(name)
    if value is None:
        return None
    if not value.isascii() or not value.isdecimal() or len(value) > 19 or not 0 < int(value) < 2 ** 63:
        raise web.HTTPBadRequest(reason=f'Invalid {name} cursor')
    return int(value)


def parse_filter(query, name, choices):
    value = query.get(name)
    if value is None:
        return None
    selected = value.split(',') if value else []
    if any(item not in choices for item in selected):
        raise web.HTTPBadRequest(reason=f'Invalid {name} filter')
    return selected


async def get_logs(request: web.Request):
    query = request.rel_url.query
    before = parse_cursor(query, 'before')
    after = parse_cursor(query, 'after')
    if before is not None and after is not None:
        raise web.HTTPBadRequest(reason='Specify either before or after')

    categories = parse_filter(query, 'categories', CATEGORIES)
    levels = parse_filter(query, 'levels', LEVELS)
    page = await logs.get_logs(request.app['pool'], categories, before, after, levels=levels)
    return web.json_response({'status': 'ok', **page})


async def clear_logs(request: web.Request):
    await request.app['log_journal'].clear(request.app['pool'])
    return web.json_response({'status': 'ok'})
