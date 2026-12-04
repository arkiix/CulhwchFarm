import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ContextType } from 'react';
import { StoreContext } from '..';
import Notifications from '../components/notifications/Notifications';
import api from '../http';
import FlagsStore from '../store/FlagsStore';
import Flags from './Flags';

jest.mock('..', () => ({ StoreContext: jest.requireActual('react').createContext(null) }));
jest.mock('../http', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock('axios', () => ({
    isAxiosError: (error: { isAxiosError?: boolean }) => error?.isAxiosError === true,
}));
jest.mock('react-chartjs-2', () => ({ Doughnut: () => null, Line: () => null }));

const noFlagsMessage = 'No flags found. Check the text or the regular expression in Settings.';

function renderFlags() {
    jest.spyOn(api, 'get').mockResolvedValue({ data: { status: 'ok', flags: [], sploits: [], info: {} } });
    const post = jest.spyOn(api, 'post');
    const stores = { flagsStore: new FlagsStore() } as ContextType<typeof StoreContext>;
    render(
        <StoreContext.Provider value={stores}>
            <Notifications>
                <Flags />
            </Notifications>
        </StoreContext.Provider>
    );
    return {
        text: screen.getByRole('textbox', { name: 'Manual check' }),
        submit: screen.getByRole('button', { name: 'Submit' }),
        notices: screen.getByRole('log', { name: 'Notifications' }),
        post,
    };
}

afterEach(() => jest.resetAllMocks());

test('shows a notification and blocks submission when the text contains no matching flags', async () => {
    const { text, submit, notices, post } = renderFlags();
    expect(text.tagName).toBe('TEXTAREA');
    expect(within(submit).getByText('0 flags')).toBeTruthy();
    expect(submit.getAttribute('aria-disabled')).toBe('true');

    post.mockResolvedValueOnce({ data: { status: 'ok', count: 0 } });
    fireEvent.change(text, { target: { value: 'No matches here\nor here' } });
    await within(submit).findByText('0 flags');
    expect(submit.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(submit);

    expect(within(notices).getByText(noFlagsMessage)).toBeTruthy();
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('flags/manual/preview', { flag: 'No matches here\nor here' });
});

test('submits the full multiline text when the preview finds flags and handles a server-side mismatch', async () => {
    const { text, submit, notices, post } = renderFlags();
    const pasted = 'output: SAMPLE-1\noutput: SAMPLE-2';
    post.mockResolvedValueOnce({ data: { status: 'ok', count: 2 } });
    post.mockResolvedValueOnce({ data: { status: 'ok', flags: [] } });
    post.mockRejectedValueOnce({ isAxiosError: true, response: { data: { error_code: 'FlagsNotFound' } } });

    fireEvent.change(text, { target: { value: pasted } });
    await within(submit).findByText('2 flags');
    expect(submit.getAttribute('aria-disabled')).toBe('false');
    fireEvent.click(submit);
    expect(post).toHaveBeenNthCalledWith(2, 'flags/manual', { flag: pasted });

    await waitFor(() => expect(submit).toHaveProperty('disabled', false));
    fireEvent.click(submit);
    expect(await within(notices).findByText(noFlagsMessage)).toBeTruthy();
    expect(within(submit).getByText('0 flags')).toBeTruthy();
    expect(submit.getAttribute('aria-disabled')).toBe('true');
});
