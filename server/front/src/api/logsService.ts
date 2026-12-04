import api from '../http';
import { IDefaultAnswer } from '../models/general';
import { allLogLevels, ILogFilters, ILogPage } from '../models/logs';

export default class LogsService {
    static async get_logs({categories, levels}: ILogFilters, cursor: {before?: string}, signal: AbortSignal) {
        const response = await api.get<ILogPage>('logs', {
            params: {
                categories: categories.join(','),
                levels: levels.length === allLogLevels.length ? undefined : levels.join(','),
                ...cursor
            },
            signal
        });
        if (response?.data.status !== 'ok') throw new Error('Could not load logs');
        return response.data;
    }

    static async clear_logs() {
        const response = await api.delete<IDefaultAnswer>('logs');
        if (response?.data.status !== 'ok') throw new Error('Could not clear logs');
    }
}
