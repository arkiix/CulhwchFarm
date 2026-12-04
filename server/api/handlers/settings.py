from itertools import chain

from aiohttp import web

import config
from database import database


def serialize_script(row):
    script = dict(row)
    script['updated_at'] = script['updated_at'].isoformat()
    return script


async def get_settings(request: web.Request):
    farm_settings = request.app['script_registry'].snapshot.settings

    return web.json_response(
        {
            'status': 'ok',
            'settings': farm_settings.__dict__
        }
    )


async def get_protocols(request: web.Request):
    pool = request.app['pool']

    sq = '''select protocol_id, protocol_name, script_hash, updated_at
            from t_protocols
            order by protocol_id;'''

    async with pool.acquire() as conn:
        protocols = await conn.fetch(sq)

    return web.json_response(
        {
            'status': 'ok',
            'protocols': [serialize_script(protocol) for protocol in protocols]
        }
    )


async def get_validators(request: web.Request):
    pool = request.app['pool']

    sq = '''select 
                v.validator_id, 
                v.validator_name,
                v.validator_is_active,
                v.script_hash,
                v.updated_at,
                coalesce(
                    jsonb_agg(to_jsonb(vp) order by vp.validator_param_id)
                        filter(where vp.validator_param_name is not null),
                    '[]'::jsonb
                ) as validator_params
            from t_validators v
            left join t_validators_params vp
                on v.validator_id = vp.validator_id
            group by v.validator_id
            order by v.validator_id;'''

    async with pool.acquire() as conn:
        validators = await conn.fetch(sq)

    return web.json_response(
        {
            'status': 'ok',
            'validators': [serialize_script(validator) for validator in validators]
        }
    )


async def update_settings(request: web.Request):
    user_data = await request.json()

    settings = user_data.get('settings')
    protocol_param_values = user_data.get('protocol_param_values')
    validator_settings = user_data.get('validator_settings')

    columns = ('regex_flag_format', 'system_protocol_id', 'submit_flag_limit', 'submit_period', 'flag_lifetime',
               'round_length')
    if 'logs_max_mib' in settings:
        limit = settings['logs_max_mib']
        if type(limit) is not int or not config.LOG_MIN_MIB <= limit <= config.LOG_MAX_MIB:
            raise web.HTTPBadRequest(reason=f'Log limit must be {config.LOG_MIN_MIB}–{config.LOG_MAX_MIB} MiB')
        columns += ('logs_max_mib',)
    params = ', '.join(f'{c} = ${n}' for n, c in enumerate(columns, 1))

    async with request.app['script_registry'].update_settings() as conn:
        protocol_id = settings.get('system_protocol_id')
        if protocol_id and not await conn.fetchval(
            'select exists(select 1 from t_protocols where protocol_id = $1);', protocol_id
        ):
            settings['system_protocol_id'] = 0

        sq = f'''update t_settings
                 set {params};'''
        await conn.execute(sq, *map(lambda c: settings.get(c), columns))

        sq = '''update t_protocols_params
                set protocol_param_value = $2
                where protocol_param_id = $1;'''
        await conn.executemany(sq, map(lambda param: (int(param[0]), param[1]), protocol_param_values.items()))

        sq = '''update t_validators
                set validator_is_active = $1
                where validator_id = $2;'''
        await conn.executemany(
            sq,
            map(lambda v: (v.get('validator_is_active'), v.get('validator_id')), validator_settings)
        )

        sq = '''update t_validators_params
                set validator_param_value = $1
                where validator_param_id = $2;'''
        await conn.executemany(
            sq,
            map(
                lambda p: (p.get('validator_param_value'), p.get('validator_param_id')),
                chain.from_iterable(v.get('validator_params') for v in validator_settings)
            )
        )

    return web.json_response(
        {
            'status': 'ok',
        }
    )


async def get_protocols_params(request: web.Request):
    protocol_id = int(request.rel_url.query.get('protocol_id'))

    async with request.app['pool'].acquire() as conn:
        protocols = await database.get_protocols_params(conn, protocol_id)

    return web.json_response(
        {
            'status': 'ok',
            'params': list(map(lambda p: p.__dict__, protocols)),
        }
    )
