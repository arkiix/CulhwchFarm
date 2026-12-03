import { fireEvent, render, screen, within } from '@testing-library/react';
import { ContextType } from 'react';
import { StoreContext } from '..';
import Notifications from '../components/notifications/Notifications';
import api from '../http';
import TeamsStore from '../store/TeamsStore';
import Teams from './Teams';

jest.mock('..', () => ({ StoreContext: jest.requireActual('react').createContext(null) }));
jest.mock('../http', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock('axios', () => ({
    isAxiosError: (error: { isAxiosError?: boolean }) => error?.isAxiosError === true,
}));

const owls = { team_id: 1, team_name: 'Owls', team_ip: '192.0.2.7' };

function renderTeams() {
    const get = jest.spyOn(api, 'get').mockResolvedValue({ data: { status: 'ok', teams: [] } });
    const post = jest.spyOn(api, 'post');
    const stores = { teamsStore: new TeamsStore() } as ContextType<typeof StoreContext>;
    const { container } = render(
        <StoreContext.Provider value={stores}>
            <Notifications>
                <Teams />
            </Notifications>
        </StoreContext.Provider>
    );
    return { container, get, post };
}

afterEach(() => jest.resetAllMocks());

test('keeps the text dialog open through a failed request and closes it after a successful retry', async () => {
    const { container, post } = renderTeams();
    let rejectRequest!: (error: Error) => void;
    post.mockImplementationOnce(() => new Promise((_, reject) => {
        rejectRequest = reject;
    }));
    post.mockResolvedValueOnce({ data: { status: 'ok', teams: [owls] } });

    const dialog = container.querySelector('dialog')!;
    dialog.showModal = () => dialog.setAttribute('open', '');
    dialog.close = () => {
        dialog.removeAttribute('open');
        fireEvent(dialog, new Event('close'));
    };
    fireEvent.click(screen.getByRole('button', { name: 'Parse Teams from Text' }));
    const modal = within(dialog);
    const input = modal.getByRole('textbox', { name: 'Team data' });
    fireEvent.change(input, { target: { value: 'Owls 192.0.2.7' } });
    fireEvent.click(modal.getByRole('button', { name: 'Add' }));

    expect(dialog.open).toBe(true);
    expect(modal.getByRole('button', { name: 'Cancel' })).toHaveProperty('disabled', true);
    expect(modal.getByRole('button', { name: 'Adding…' })).toHaveProperty('disabled', true);
    expect(fireEvent(dialog, new Event('cancel', { cancelable: true }))).toBe(false);

    rejectRequest(new Error('Network failed'));
    const modalNotifications = within(modal.getByRole('log', { name: 'Notifications' }));
    expect(await modalNotifications.findByText('Could not add teams.')).toBeTruthy();
    expect(dialog.open).toBe(true);
    expect(input).toHaveProperty('value', 'Owls 192.0.2.7');

    fireEvent.click(modal.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('Team added.')).toBeTruthy();
    expect(dialog.open).toBe(false);
    expect(screen.getByRole('cell', { name: 'Owls' })).toBeTruthy();
});

test('dismisses only the clicked Add Team notification and leaves it out of keyboard focus', async () => {
    const { post } = renderTeams();
    post.mockRejectedValueOnce({
        isAxiosError: true,
        response: { data: { error_code: 'TeamExists' } },
    });
    post.mockResolvedValueOnce({ data: { status: 'ok', teams: [owls] } });
    fireEvent.change(screen.getByPlaceholderText('89cr3w'), { target: { value: 'Owls' } });
    fireEvent.change(screen.getByPlaceholderText('192.168.0.1'), { target: { value: '192.0.2.7' } });
    const add = screen.getByRole('button', { name: 'ADD' });
    const notices = within(screen.getByRole('log', { name: 'Notifications' }));
    fireEvent.click(add);
    const errorMessage = 'IP addresses must be unique. Check for duplicates.';
    const errorNotice = await notices.findByText(errorMessage);

    fireEvent.click(add);
    const successNotice = await notices.findByText('Team added.');
    expect(screen.getByRole('cell', { name: 'Owls' })).toBeTruthy();

    errorNotice.focus();
    expect(document.activeElement).not.toBe(errorNotice);

    fireEvent.click(errorNotice);
    expect(notices.queryByText(errorMessage)).toBeNull();
    expect(notices.getByText('Team added.')).toBe(successNotice);
});

test('shows error and success notifications for Generate Teams', async () => {
    const { get, post } = renderTeams();
    post.mockRejectedValueOnce({
        isAxiosError: true,
        response: { data: { error_code: 'IpAddressInvalid' } },
    });
    post.mockResolvedValueOnce({ data: { status: 'ok' } });
    fireEvent.change(screen.getByPlaceholderText('Team #$'), { target: { value: 'Team $' } });
    fireEvent.change(screen.getByPlaceholderText('192.168.0.$'), { target: { value: '192.0.2.$' } });
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '1' } });
    const generate = screen.getByRole('button', { name: 'GEN' });
    fireEvent.click(generate);
    expect(await screen.findByText('Check the IP address or generated range.')).toBeTruthy();

    get.mockResolvedValueOnce({ data: { status: 'ok', teams: [owls] } });
    fireEvent.click(generate);
    expect(await screen.findByText('Teams generated.')).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'Owls' })).toBeTruthy();
});
