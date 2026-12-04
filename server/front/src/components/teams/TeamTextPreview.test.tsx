import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import TeamTextPreview from './TeamTextPreview';

jest.mock('axios', () => ({ isAxiosError: () => false }));

test('keeps Add in place and shows a modal notification when there are no teams to add', async () => {
    const addTeams = jest.fn().mockResolvedValue(undefined);
    render(<TeamTextPreview adding={false} onAdd={addTeams} />);
    const dialog = screen.getByRole<HTMLDialogElement>('dialog', { hidden: true });
    dialog.showModal = () => dialog.setAttribute('open', '');
    dialog.close = jest.fn(() => {
        dialog.removeAttribute('open');
        fireEvent(dialog, new Event('close'));
    });

    const open = screen.getByRole('button', { name: 'Parse Teams from Text' });
    fireEvent.click(open);
    const modal = within(dialog);
    const add = modal.getByRole('button', { name: 'Add' });
    const input = modal.getByRole('textbox', { name: 'Team data' });
    const notices = modal.getByRole('log', { name: 'Notifications' });
    const teamHeader = modal.getByRole('columnheader', { name: /^Team/ });

    expect(teamHeader.textContent).toBe('Team (0)');
    expect(add.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(add);
    expect(notices.textContent).toContain('No team records found');
    expect(addTeams).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: 'Owls 192.0.2.7\nFoxes 192.0.2.8' } });
    expect(teamHeader.textContent).toBe('Team (2)');

    fireEvent.change(input, { target: { value: 'Team IP\nOwls 999.0.2.7' } });
    expect(teamHeader.textContent).toBe('Team (0)');
    expect(add.getAttribute('aria-disabled')).toBe('true');
    expect(modal.queryByText('Every team record must contain a valid IPv4 or IPv6 address')).toBeNull();
    fireEvent.click(add);
    expect(notices.textContent).toContain('Every team record must contain a valid IPv4 or IPv6 address');
    expect(addTeams).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: 'Owls 192.0.2.7' } });
    expect(teamHeader.textContent).toBe('Team (1)');
    expect(modal.getByRole('button', { name: 'Add' })).toBe(add);
    expect(add.getAttribute('aria-disabled')).toBe('false');
    fireEvent.click(add);
    await waitFor(() => expect(dialog.close).toHaveBeenCalledTimes(1));
    expect(addTeams).toHaveBeenCalledWith([{ team_name: 'Owls', team_ip: '192.0.2.7' }]);

    fireEvent.click(open);
    expect(modal.getByRole('textbox')).toHaveProperty('value', '');
    expect(modal.getByRole('log', { name: 'Notifications' }).textContent).toBe('');
});

test('dismisses the dialog only when a click starts and ends on the backdrop and adding is idle', () => {
    const addTeams = jest.fn();
    const { rerender } = render(<TeamTextPreview adding={true} onAdd={addTeams} />);
    const dialog = screen.getByRole<HTMLDialogElement>('dialog', { hidden: true });
    dialog.showModal = () => dialog.setAttribute('open', '');
    dialog.close = jest.fn(() => dialog.removeAttribute('open'));
    jest.spyOn(dialog, 'getBoundingClientRect').mockReturnValue({
        ...dialog.getBoundingClientRect(), left: 20, right: 200, top: 20, bottom: 200,
    });
    const inside = { clientX: 24, clientY: 24 };
    const outside = { clientX: 8, clientY: 8 };
    const press = (position: MouseEventInit) => fireEvent(dialog, new MouseEvent('pointerdown', {
        bubbles: true,
        ...position,
    }));

    fireEvent.click(screen.getByRole('button', { name: 'Parse Teams from Text' }));
    press(outside);
    fireEvent.click(dialog, outside);
    expect(dialog.open).toBe(true);

    rerender(<TeamTextPreview adding={false} onAdd={addTeams} />);
    press(inside);
    fireEvent.click(dialog, inside);
    press(inside);
    fireEvent.click(dialog, outside);
    expect(dialog.open).toBe(true);

    press(outside);
    fireEvent.click(dialog, outside);
    expect(dialog.open).toBe(false);
});
