import { memo, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import LogsService from '../api/logsService';
import { NotificationsContext } from '../components/notifications/Notifications';
import { allLogCategories, allLogLevels, ILogEntry, ILogStorage, LogLevel, logCategories } from '../models/logs';
import styles from './Logs.module.css';

type LoadMode = 'latest' | 'older' | 'refresh';

interface History {
    entries: ILogEntry[];
    hasOlder: boolean;
    clearedAt: string | null;
}

const emptyHistory: History = { entries: [], hasOlder: false, clearedAt: null };
const logTime = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    fractionalSecondDigits: 3, hourCycle: 'h23'
});
const storageSize = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
const kibibyte = 1024;
const mebibyte = kibibyte * kibibyte;

function formatUsedStorage(bytes: number) {
    if (bytes < kibibyte) return `${bytes} B`;
    if (bytes < mebibyte) return `${storageSize.format(bytes / kibibyte)} KiB`;
    return `${storageSize.format(bytes / mebibyte)} MiB`;
}

function toggle<T>(current: readonly T[], value: T) {
    return current.includes(value) ? current.filter(item => item !== value) : [...current, value];
}

const LogEntry = memo(function LogEntry({ entry }: {entry: ILogEntry}) {
    return (
        <li className={styles.entry}>
            <div className={styles.entry__line}>
                <time dateTime={entry.created_at} className={styles.entry__time}>{logTime.format(new Date(entry.created_at))}</time>
                <span className={styles.entry__level}>{entry.level}</span>
                <span className={`${styles.entry__category} ${styles[entry.category]}`}>{logCategories[entry.category]}</span>
                <span className={styles.entry__source}>{entry.source}</span>
                <span className={styles.entry__message}>{entry.message}</span>
            </div>
            {entry.traceback && <details className={styles.traceback}>
                <summary>Traceback</summary>
                <pre>{entry.traceback}</pre>
            </details>}
        </li>
    );
});

function Logs() {
    const notify = useContext(NotificationsContext);
    const [categories, setCategories] = useState(allLogCategories);
    const [levels, setLevels] = useState<readonly LogLevel[]>(allLogLevels);
    const [history, setHistory] = useState(emptyHistory);
    const [storage, setStorage] = useState<ILogStorage | null>(null);
    const [loading, setLoading] = useState<LoadMode | null>(null);
    const refreshing = loading === 'refresh';
    const emptyMessage = categories.length === 0 || levels.length === 0
        ? 'Select a category and a level to view logs.'
        : loading && 'Loading logs…';
    const historyRef = useRef(emptyHistory);
    const request = useRef<AbortController | null>(null);
    const consolePane = useRef<HTMLDivElement>(null);
    const scrollChange = useRef<{ bottom: boolean; height: number } | null>(null);

    const load = useCallback(async (mode: LoadMode) => {
        if (mode === 'older' && request.current) return;
        request.current?.abort();

        const previous = historyRef.current;
        if (mode === 'latest') {
            historyRef.current = emptyHistory;
            setHistory(emptyHistory);
        }
        const controller = new AbortController();
        request.current = controller;
        setLoading(mode);
        try {
            let prepend = mode === 'older';
            const cursor = prepend ? { before: previous.entries[0]?.id } : {};
            const filters = { categories, levels };
            let page = await LogsService.get_logs(filters, cursor, controller.signal);
            if (controller.signal.aborted) return;

            if (prepend && page.cleared_at !== previous.clearedAt) {
                prepend = false;
                page = await LogsService.get_logs(filters, {}, controller.signal);
                if (controller.signal.aborted) return;
            }

            const oldestId = page.oldest_id;
            const retained = prepend && oldestId
                ? previous.entries.filter(entry => BigInt(entry.id) >= BigInt(oldestId))
                : [];
            const next: History = {
                entries: prepend ? [...page.entries, ...retained] : page.entries,
                hasOlder: page.has_more,
                clearedAt: page.cleared_at
            };
            const pane = consolePane.current;
            if (pane) scrollChange.current = { bottom: !prepend, height: pane.scrollHeight };

            historyRef.current = next;
            setHistory(next);
            setStorage(page.storage);
        } catch {
            if (!controller.signal.aborted) notify('Could not load logs. Try Refresh.', 'error');
        } finally {
            if (request.current === controller) {
                request.current = null;
                setLoading(null);
            }
        }
    }, [categories, levels, notify]);

    useEffect(() => {
        void load('latest');
        return () => request.current?.abort();
    }, [load]);

    useLayoutEffect(() => {
        const pane = consolePane.current;
        const change = scrollChange.current;
        if (pane && change) {
            pane.scrollTop = change.bottom ? pane.scrollHeight : pane.scrollTop + pane.scrollHeight - change.height;
            scrollChange.current = null;
        }
    }, [history.entries]);

    function onScroll(event: React.UIEvent<HTMLDivElement>) {
        if (event.currentTarget.scrollTop < 48 && history.hasOlder) void load('older');
    }

    return (
        <>
            <section className={`container page-container ${styles.logs}`}>
                <div className={styles.layout}>
                    <div className={styles.filters}>
                        <h1>Logs</h1>
                        <fieldset className={styles.filter_group} aria-label="Log categories">
                            {allLogCategories.map(category => (
                                <label key={category} className={styles[category]}>
                                    <input type="checkbox" checked={categories.includes(category)}
                                        onChange={() => setCategories(current => toggle(current, category))} />
                                    <span className={styles.marker} aria-hidden="true" />
                                    {logCategories[category]}
                                </label>
                            ))}
                        </fieldset>
                        <fieldset className={styles.filter_group} aria-label="Log levels">
                            {allLogLevels.map(level => (
                                <label key={level}>
                                    <input type="checkbox" checked={levels.includes(level)}
                                        onChange={() => setLevels(current => toggle(current, level))} />
                                    {level}
                                </label>
                            ))}
                        </fieldset>
                        <button className={styles.refresh} type="button" onClick={() => load('refresh')}
                            disabled={refreshing} aria-label="Refresh" aria-busy={refreshing}>
                            {refreshing ? <span className="button__loading__spinner" aria-hidden="true" /> : 'Refresh'}
                        </button>
                        <output className={styles.storage} aria-label="Log storage" title="Stored data across all log categories">
                            {storage
                                ? `${formatUsedStorage(storage.used_bytes)} / ${storage.limit_mib} MiB`
                                : '—'}
                        </output>
                    </div>
                    <div className={styles.console} ref={consolePane} onScroll={onScroll} tabIndex={0}
                        role="region" aria-label="Log entries" aria-busy={loading !== null}>
                        {loading === 'older' && <div className={styles.loading} role="status">Loading older logs…</div>}
                        {history.entries.length > 0
                            ? <ul className={styles.entries}>
                                {history.entries.map(entry => <LogEntry entry={entry} key={entry.id} />)}
                            </ul>
                            : emptyMessage && <p className={styles.empty}>{emptyMessage}</p>}
                    </div>
                </div>
            </section>
        </>
    );
}

export default Logs;
