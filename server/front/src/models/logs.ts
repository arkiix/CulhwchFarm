export const logCategories = {
    api: 'API',
    submit: 'Submit Loop',
    validators: 'Validators',
    protocols: 'Protocols',
    database: 'Database'
} as const;

export type LogCategory = keyof typeof logCategories;
export const allLogCategories = Object.keys(logCategories) as LogCategory[];
export const allLogLevels = ['INFO', 'WARNING', 'ERROR', 'CRITICAL'] as const;
export type LogLevel = typeof allLogLevels[number];

export interface ILogFilters {
    categories: LogCategory[];
    levels: readonly LogLevel[];
}

export interface ILogEntry {
    id: string;
    created_at: string;
    category: LogCategory;
    level: string;
    source: string;
    message: string;
    traceback: string | null;
}

export interface ILogStorage {
    used_bytes: number;
    limit_mib: number;
}

export interface ILogPage {
    status: string;
    entries: ILogEntry[];
    oldest_id: string | null;
    cleared_at: string;
    has_more: boolean;
    storage: ILogStorage;
}
