import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import api from '../http';
import Notifications from '../components/notifications/Notifications';
import { allLogCategories, ILogPage } from '../models/logs';
import Logs from './Logs';

jest.mock('../http', () => ({ __esModule: true, default: { get: jest.fn() } }));

function page(id: string, message: string, hasMore = false): { data: ILogPage } {
    return {
        data: {
            status: 'ok',
            entries: [{
                id,
                message,
                created_at: '2026-12-04T10:00:00Z',
                category: 'protocols',
                level: 'ERROR',
                source: 'example.py',
                traceback: null
            }],
            oldest_id: '1',
            cleared_at: '2026-12-04T00:00:00Z',
            has_more: hasMore,
            storage: { used_bytes: 100, limit_mib: 20 }
        }
    };
}

afterEach(() => jest.resetAllMocks());

test('refreshes to the latest filtered page and paginates from its oldest entry', async () => {
    const get = jest.spyOn(api, 'get').mockResolvedValueOnce(page('1', 'Initial entry'))
        .mockResolvedValueOnce(page('3', 'Filtered entry', true));
    render(<Logs />);
    await screen.findByText('Initial entry');
    fireEvent.click(screen.getByRole('checkbox', { name: 'INFO' }));
    await screen.findByText('Filtered entry');

    const pane = screen.getByRole('region', { name: 'Log entries' });
    Object.defineProperty(pane, 'scrollHeight', { value: 1000 });
    pane.scrollTop = 100;
    const refresh = screen.getByRole('button', { name: 'Refresh' });
    get.mockResolvedValueOnce(page('501', 'Latest entry', true));
    fireEvent.click(refresh);

    expect(refresh.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByText('Filtered entry')).toBeTruthy();
    await screen.findByText('Latest entry');
    const filters = { categories: allLogCategories.join(','), levels: 'WARNING,ERROR,CRITICAL' };
    expect(get).toHaveBeenLastCalledWith('logs', expect.objectContaining({ params: filters }));
    expect(screen.queryByText('Filtered entry')).toBeNull();
    expect(pane.scrollTop).toBe(1000);

    get.mockResolvedValueOnce(page('500', 'Older entry'));
    pane.scrollTop = 0;
    fireEvent.scroll(pane);
    await screen.findByText('Older entry');
    expect(get).toHaveBeenLastCalledWith('logs', expect.objectContaining({ params: { ...filters, before: '501' } }));
    expect(screen.getByText('Latest entry')).toBeTruthy();
});

test('refreshes quietly when there are no new entries', async () => {
    const get = jest.spyOn(api, 'get').mockResolvedValue(page('1', 'Existing entry'));
    render(<Logs />);
    await screen.findByText('Existing entry');
    const refresh = screen.getByRole('button', { name: 'Refresh' });
    fireEvent.click(refresh);
    await waitFor(() => expect(refresh.getAttribute('aria-busy')).toBe('false'));
    expect(get).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('No new logs.')).toBeNull();
    expect(screen.getAllByText('Existing entry')).toHaveLength(1);
});

test('reports refresh errors through notifications and keeps existing entries visible', async () => {
    jest.spyOn(api, 'get').mockResolvedValueOnce(page('1', 'Existing entry')).mockRejectedValueOnce(new Error());
    render(<Notifications><Logs /></Notifications>);
    await screen.findByText('Existing entry');

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));

    const notices = within(screen.getByRole('log', { name: 'Notifications' }));
    expect(await notices.findByText('Could not load logs. Try Refresh.')).toBeTruthy();
    expect(screen.getByText('Existing entry')).toBeTruthy();
});
