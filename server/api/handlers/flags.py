import re

import asyncpg
from aiohttp import web

import exceptions
import models
from script_log import log, script_context


DISPLAY_COLUMNS = ('flag', 'sploit_name', 'team_name', 'create_dt', 'status_name', 'response')


async def get_flags(request: web.Request):
    page_num = int(request.rel_url.query.get('page_num'))
    sploit_id = request.rel_url.query.get('sploit_id')

    sq = f'''select {", ".join(DISPLAY_COLUMNS)}
             from v_flags
             where ($2::int is not null and sploit_id = $2)
                or $2::int is null
             order by flag_id desc
             limit 100 offset $1;'''

    async with request.app['pool'].acquire() as conn:
        flags = await conn.fetch(sq, (page_num - 1) * 100, int(sploit_id) if sploit_id else None)

    return web.json_response(
        {
            'status': 'ok',
            'flags': list(map(lambda t: dict(t), flags))
        }
    )


async def extract_manual_flags(request: web.Request) -> list[str]:
    text = (await request.json()).get('flag')
    regex = request.app['script_registry'].snapshot.settings.regex_flag_format
    if not isinstance(text, str) or not text or not regex:
        return []

    try:
        pattern = re.compile(regex)
    except (re.error, OverflowError):
        return []

    # Preserve extraction from a single capture group, as with re.findall.
    group = 1 if pattern.groups == 1 else 0
    return [flag for match in pattern.finditer(text) if (flag := match.group(group))]


async def preview_manual_flags(request: web.Request):
    flags = await extract_manual_flags(request)
    return web.json_response({'status': 'ok', 'count': len(flags)})


async def manual_submit_flag(request: web.Request):  # Нужно встроить валидаторы
    flags = await extract_manual_flags(request)

    if not flags:
        raise exceptions.FlagsNotFound

    sq = f'''insert into t_flags (flag, sploit_id, team_id)
             values ($1, -1, -1)
             returning flag_id;'''

    async with request.app['pool'].acquire() as conn:
        flags_id = []
        existing_flags = 0

        for flag in flags:
            try:
                flags_id.append(await conn.fetchval(sq, flag))
            except asyncpg.exceptions.UniqueViolationError:
                existing_flags += 1

        if existing_flags == len(flags):
            raise exceptions.FlagExists

        sq = f'''select {", ".join(DISPLAY_COLUMNS)}
                 from v_flags
                 where flag_id = any($1);'''

        flags = await conn.fetch(sq, flags_id)

    return web.json_response(
        {
            'status': 'ok',
            'flags': list(map(lambda t: dict(t), flags))
        }
    )


async def submit_flags(request: web.Request):
    flags = await request.json()

    if not flags:
        raise exceptions.FlagsNotFound

    flags = list(map(lambda f: models.Flag(**f), flags))

    validators = request.app['script_registry'].snapshot.validators

    for validator in validators:
        version = validator.script
        with script_context('validators', validator.name, version.content_hash if version else None):
            if version is None:
                log.error('Active validator is unavailable')
                raise exceptions.ValidatorUnavailable
            if validator.params_error is not None:
                raise exceptions.ValidatorUnavailable
            try:
                flags = [flag async for flag in version.handler(flags, request.app, validator.config_for_call())]
            except (Exception, SystemExit) as exc:
                log.exception('Validator failed')
                raise exceptions.ServerError from exc

    async with request.app['pool'].acquire() as conn:
        sq = '''insert into t_flags (flag, sploit_id, team_id)
                values ($1, $2, $3)
                on conflict do nothing;'''

        await conn.executemany(sq, map(lambda f: (f.flag, f.sploit_id, f.team_id), flags))

    return web.json_response(
        {
            'status': 'ok'
        }
    )


async def get_info(request: web.Request):
    count_rounds = int(request.rel_url.query.get('count_rounds'))

    sploit_id = request.rel_url.query.get('sploit_id')
    sploit_id = int(sploit_id) if sploit_id else None

    async with request.app['pool'].acquire() as conn:
        result_info = await conn.fetchval('select get_info_flags($1::int2);', sploit_id)

        result_info['rounds_info'] = await conn.fetchval(
            'select get_round_statistics($1::int2, $2, $3);',
            sploit_id,
            request.app['script_registry'].snapshot.settings.round_length,
            count_rounds
        )

    return web.json_response(
        {
            'status': 'ok',
            'info': result_info
        }
    )


async def delete_flags(request: web.Request):
    async with request.app['pool'].acquire() as conn:
        await conn.execute('delete from t_flags;')

    return web.json_response(
        {
            'status': 'ok'
        }
    )
