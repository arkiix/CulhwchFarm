import logging
import json

import asyncpg

import models
import config


logger = logging.getLogger('culhwch.database')


async def create_pool() -> asyncpg.Pool:
    async def init_connection(conn):
        await conn.set_type_codec(
            'jsonb',
            encoder=json.dumps,
            decoder=json.loads,
            schema='pg_catalog'
        )

    pool = await asyncpg.create_pool(
        host=config.DB_HOST,
        database=config.DB_DATABASE,
        user=config.DB_USER,
        password=config.DB_PASSWORD,
        init=init_connection
    )

    try:
        await init_objects(pool)
        logger.info('Database initialized')
    except asyncpg.exceptions.DuplicateTableError:
        pass
    except Exception:
        await pool.close()
        raise

    logger.info('Database pool connected')

    return pool


async def init_objects(pool) -> None:
    async with pool.acquire() as conn:
        sqs = []
        for file in ('tables', 'views', 'functions'):
            with open(f'database/{file}.sql', 'r') as f:
                sqs.append(f.read())

        await conn.execute('\n\n'.join(sqs))


async def sync_scripts(conn, kind, filenames, changed):
    table = f't_{kind}s'
    script_id = f'{kind}_id'
    script_name = f'{kind}_name'
    param_name = f'{kind}_param_name'
    filenames = sorted(filenames)

    await conn.execute(
        f'''delete from {table}_params
            where {script_id} in (
                select {script_id} from {table} where not ({script_name} = any($1::text[]))
            );''',
        filenames
    )
    await conn.execute(
        f'delete from {table} where not ({script_name} = any($1::text[]));',
        filenames
    )

    for name, script in changed.items():
        row_id = await conn.fetchval(
            f'''update {table}
                set updated_at = case when script_hash = $2 then updated_at else now() end,
                    script_hash = $2
                where {script_name} = $1
                returning {script_id};''',
            name, script.content_hash
        )
        if row_id is None:
            row_id = await conn.fetchval(
                f'''insert into {table} ({script_name}, script_hash)
                    values ($1, $2)
                    returning {script_id};''',
                name, script.content_hash
            )

        await conn.execute(
            f'''delete from {table}_params
                where {script_id} = $1 and not ({param_name} = any($2::text[]));''',
            row_id, script.params
        )
        await conn.execute(
            f'''insert into {table}_params ({script_id}, {param_name})
                select $1, name
                from unnest($2::text[]) as new_params(name)
                where not exists (
                    select 1 from {table}_params
                    where {script_id} = $1 and {param_name} = new_params.name
                );''',
            row_id, script.params
        )

    if kind == 'protocol':
        await conn.execute(
            '''update t_settings s
               set system_protocol_id = 0
               where s.system_protocol_id <> 0 and not exists (
                   select 1 from t_protocols p where p.protocol_id = s.system_protocol_id
               );'''
        )


async def get_settings(conn) -> models.Settings:
    sq = '''select regex_flag_format, system_protocol_id, submit_flag_limit, submit_period, flag_lifetime, round_length,
                   logs_max_mib
            from t_settings;'''

    return models.Settings(*await conn.fetchrow(sq))


async def get_protocols_params(conn, protocol_id) -> list[models.ProtocolParam]:
    sq = '''select protocol_param_id, protocol_id, protocol_param_name, protocol_param_value
            from t_protocols_params
            where protocol_id = $1
            order by protocol_param_id;'''
    return [models.ProtocolParam(*row) for row in await conn.fetch(sq, protocol_id)]


async def get_active_validators(conn) -> list[models.Validator]:
    sq = '''select 
                v.validator_id, 
                v.validator_name,
                coalesce(
                    jsonb_object_agg(vp.validator_param_name, vp.validator_param_value)
                        filter(where vp.validator_param_name is not null),
                    '{}'::jsonb
                ) as validator_params
            from t_validators v
            left join t_validators_params vp
                on v.validator_id = vp.validator_id
            where v.validator_is_active is true
            group by 1, 2
            order by v.validator_id;'''

    return [models.Validator(*row) for row in await conn.fetch(sq)]
