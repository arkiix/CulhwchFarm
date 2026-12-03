import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import App from '../../App';
import { StoreContext } from '../..';
import AuthStore from '../../store/AuthStore';
import FlagsStore from '../../store/FlagsStore';
import SettingsStore from '../../store/SettingsStore';
import TeamsStore from '../../store/TeamsStore';

jest.mock('../..', () => ({
    StoreContext: jest.requireActual('react').createContext(null)
}));

jest.mock('../../http', () => ({ __esModule: true, default: { get: () => new Promise(() => {}) } }));
jest.mock('../../theme', () => ({ getTheme: () => 'system' }));
jest.mock('axios', () => ({}));
jest.mock('react-chartjs-2', () => ({ Doughnut: () => null }));

function CurrentPath() {
    return <output>{useLocation().pathname}</output>;
}

test('switching tabs keeps the header and logo mounted', () => {
    const authStore = new AuthStore();
    authStore.setAuth(true);

    render(
        <StoreContext.Provider value={{
            authStore,
            flagsStore: new FlagsStore(),
            settingsStore: new SettingsStore(),
            teamsStore: new TeamsStore()
        }}>
            <MemoryRouter initialEntries={['/teams/']}>
                <App />
                <CurrentPath />
            </MemoryRouter>
        </StoreContext.Provider>
    );

    const currentPath = screen.getByRole('status');
    expect(currentPath.textContent).toBe('/teams/');
    expect(screen.getByRole('link', { current: 'page' }).textContent).toBe('Teams');
    const header = screen.getByRole('banner');
    const logo = header.querySelector('img');
    expect(logo).not.toBeNull();

    for (const [name, path] of [['Flags', '/'], ['Settings', '/settings'], ['Logs', '/logs'], ['Teams', '/teams']]) {
        const link = screen.getByRole('link', { name });
        expect(fireEvent.click(link)).toBe(false);
        expect(currentPath.textContent).toBe(path);
        const currentHeader = screen.getByRole('banner');
        expect(currentHeader.querySelector('img')).toBe(logo);
        expect(currentHeader).toBe(header);
        expect(screen.getByRole('link', { current: 'page' })).toBe(link);
    }
});
