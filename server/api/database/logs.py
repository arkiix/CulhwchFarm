PAGE_SIZE = 200
PRUNE_BATCH_SIZE = 2000
MIB = 1024 * 1024


async def store_logs(pool, entries):
    async with pool.acquire() as conn, conn.transaction():
        await conn.execute('select singleton from t_log_state for update;')
        await conn.execute(
            '''with inserted as (
                   insert into t_logs (event_id, created_at, category, level, source, message, traceback)
                   select event_id, created_at, category, level, source, message, traceback
                   from jsonb_to_recordset($1::jsonb) as entry(
                       event_id uuid, created_at timestamptz, category text, level text,
                       source text, message text, traceback text
                   )
                   where created_at > (select cleared_at from t_log_state)
                   on conflict (event_id) do nothing
                   returning size_bytes
               )
               update t_log_state
               set size_bytes = size_bytes + (select coalesce(sum(size_bytes), 0) from inserted);''',
            entries
        )


async def prune_logs(pool):
    async with pool.acquire() as conn, conn.transaction():
        size, max_mib = await conn.fetchrow(
            'select size_bytes, (select logs_max_mib from t_settings) from t_log_state for update;'
        )
        limit = max_mib * MIB
        excess = size - limit
        if excess <= 0:
            return limit, False

        remaining_size = await conn.fetchval(
            '''with oldest as (
                   select log_id, size_bytes, sum(size_bytes) over (order by log_id) as total
                   from (select log_id, size_bytes from t_logs order by log_id limit $1) batch
               ), removed as (
                   delete from t_logs
                   using oldest
                   where t_logs.log_id = oldest.log_id and oldest.total - oldest.size_bytes < $2
                   returning t_logs.size_bytes
               )
               update t_log_state
               set size_bytes = size_bytes - (select coalesce(sum(size_bytes), 0) from removed)
               returning size_bytes;''',
            PRUNE_BATCH_SIZE, excess
        )
        return limit, remaining_size > limit


async def clear_logs(pool, cutoff):
    async with pool.acquire() as conn, conn.transaction():
        await conn.execute(
            '''update t_log_state set size_bytes = 0, cleared_at = greatest(cleared_at, $1);''',
            cutoff
        )
        await conn.execute('truncate t_logs;')


async def get_logs(pool, categories, before, after, *, levels=None):
    comparator, order = ('>', 'asc') if after is not None else ('<', 'desc')
    include_entries = categories != [] and levels != []
    rows = []
    async with pool.acquire() as conn, conn.transaction(isolation='repeatable_read', readonly=True):
        bounds = await conn.fetchrow(
            '''select case when $1 then (select min(log_id) from t_logs)::text end as oldest_id,
                      cleared_at::text, size_bytes, (select logs_max_mib from t_settings) as limit_mib
               from t_log_state;''',
            include_entries
        )
        if include_entries:
            rows = await conn.fetch(
                f'''select log_id::text as id, created_at, category, level, source, message, traceback
                    from t_logs
                    where ($1::text[] is null or category = any($1))
                      and ($2::text[] is null or level = any($2))
                      and ($3::bigint is null or log_id {comparator} $3)
                    order by log_id {order}
                    limit $4;''',
                categories, levels, after if after is not None else before, PAGE_SIZE + 1
            )

    entries = []
    for row in rows[:PAGE_SIZE]:
        entry = dict(row)
        entry['created_at'] = entry['created_at'].isoformat()
        entries.append(entry)
    if after is None:
        entries.reverse()
    return {
        'entries': entries,
        'oldest_id': bounds['oldest_id'],
        'cleared_at': bounds['cleared_at'],
        'has_more': len(rows) > PAGE_SIZE,
        'storage': {
            'used_bytes': bounds['size_bytes'],
            'limit_mib': bounds['limit_mib']
        }
    }
