import logging
import random
import time
from collections import defaultdict

import psycopg2

from models import Flag, FlagSubmit
import config
from script_log import log, script_context
from scripts import ConfiguredScript


logger = logging.getLogger('culhwch.submit')
database_logger = logging.getLogger('culhwch.database')
conn_db = None


def get_queued_flags() -> list[Flag]:
    sq = '''select f.flag_id, f.flag
            from t_flags f
            left join t_flag_submits fs
                on f.flag_id = fs.flag_id
            where status_id is null
                or status_id = 0;'''

    cur = conn_db.cursor()
    cur.execute(sq)
    flags = cur.fetchall()
    cur.close()

    return [Flag(flag_id=flag[0], flag=flag[1]) for flag in flags]


def get_fair_share(groups, limit):
    if not groups:
        return []

    groups = sorted(groups, key=len)
    places_left = limit
    group_count = len(groups)
    fair_share = places_left // group_count

    result = []
    residuals = []
    for group in groups:
        if len(group) <= fair_share:
            result += group

            places_left -= len(group)
            group_count -= 1
            if group_count > 0:
                fair_share = places_left // group_count
        else:
            selected = random.sample(group, fair_share + 1)
            result += selected[:-1]
            residuals.append(selected[-1])
    result += random.sample(residuals, min(limit - len(result), len(residuals)))

    random.shuffle(result)
    return result
    

def submit_flags(flags: list[Flag], protocol: ConfiguredScript) -> list[FlagSubmit] | None:
    with script_context('protocols', protocol.name, protocol.script.content_hash):
        try:
            params = protocol.config_for_call()
            log.info('Received %d flags with %r', len(flags), params)
            return list(protocol.script.handler(flags, params))
        except (Exception, SystemExit):
            log.exception('Protocol failed')


def connect_database():
    return psycopg2.connect(
        dbname=config.DB_DATABASE,
        user=config.DB_USER,
        password=config.DB_PASSWORD,
        host=config.DB_HOST
    )


def run_loop(registry):
    global conn_db
    conn_db = connect_database()

    logger.info('Submit loop started')
    unavailable_protocol = None

    while True:
        try:
            submit_start_time = time.time()

            settings = registry.snapshot.settings

            sq = '''insert into t_flag_submits (flag_id, status_id, response)
                    select f.flag_id, 1, 'Flag expired'
                    from t_flags f
                    left join t_flag_submits fs
                        on f.flag_id = fs.flag_id
                    where create_dt < now() - interval '%s seconds' and fs.flag_id is null'''

            cur = conn_db.cursor()
            cur.execute(sq, (settings.flag_lifetime,))
            conn_db.commit()
            cur.close()

            protocol = registry.snapshot.protocol
            if protocol is None or protocol.params_error is not None:
                unavailable_protocol = None
                time.sleep(3)
                continue

            if protocol.script is None:
                if unavailable_protocol != protocol.name:
                    logger.warning('Selected protocol %s is unavailable', protocol.name)
                    unavailable_protocol = protocol.name
                time.sleep(3)
                continue

            unavailable_protocol = None
            queued_flags = get_queued_flags()
            if queued_flags:
                grouped_flags = defaultdict(list)
                for item in queued_flags:
                    grouped_flags[item.sploit_id, item.team_id].append(item)

                snapshot = registry.snapshot
                settings = snapshot.settings
                protocol = snapshot.protocol
                if protocol is None or protocol.script is None or protocol.params_error is not None:
                    continue

                flags = get_fair_share(grouped_flags.values(), settings.submit_flag_limit)

                results = submit_flags(flags, protocol)

                if results:
                    rows = map(
                        lambda fs: {
                            'flag': fs.flag,
                            'status_id': fs.status_id.value,
                            'response': fs.response
                        },
                        results
                    )

                    sq = '''insert into t_flag_submits as fs (status_id, response, flag_id)
                            values (%(status_id)s, %(response)s, (
                                select flag_id
                                from t_flags
                                where flag = %(flag)s
                            ))
                            on conflict(flag_id) do update
                            set status_id = %(status_id)s,
                                response = %(response)s
                            where fs.flag_id = (
                                select flag_id
                                from t_flags
                                where flag = %(flag)s
                            );'''

                    cur = conn_db.cursor()
                    cur.executemany(sq, rows)
                    conn_db.commit()
                    cur.close()
                    logger.info('Processed %d results for %d submitted flags', len(results), len(flags))

            submit_spent = time.time() - submit_start_time

            if settings.submit_period > submit_spent:
                time.sleep(settings.submit_period - submit_spent)

        except psycopg2.InterfaceError:
            database_logger.exception('Submit connection lost. Reconnecting')
            conn_db = connect_database()

        except psycopg2.Error:
            database_logger.exception('Submit database operation failed')
            if not conn_db.closed:
                conn_db.rollback()
            time.sleep(3)

        except Exception:
            logger.exception('Submit iteration failed')
            time.sleep(3)
