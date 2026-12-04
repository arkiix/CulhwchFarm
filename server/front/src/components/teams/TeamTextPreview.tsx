import { useContext, useMemo, useRef, useState } from 'react';
import { IAddTeamData } from '../../models/teams';
import Notifications, { NotificationsContext } from '../notifications/Notifications';
import { useDialogBackdrop } from '../useDialogBackdrop';
import { parseTeamText } from './parseTeamText';
import { teamRequestError } from './teamRequestError';
import styles from './TeamTextPreview.module.css';

const errors = {
    noRecords: 'No team records found',
    incomplete: 'The pasted text has an incomplete team record',
    invalidAddress: 'Every team record must contain a valid IPv4 or IPv6 address',
    ambiguous: 'The pasted text has more than one possible interpretation',
    unknownFormat: 'The text format could not be recognized',
};

interface TeamTextPreviewProps {
    adding: boolean;
    onAdd: (teams: IAddTeamData[]) => Promise<void>;
}

export default function TeamTextPreview({ adding, onAdd }: TeamTextPreviewProps) {
    const notify = useContext(NotificationsContext);
    const dialog = useRef<HTMLDialogElement>(null);
    const [session, setSession] = useState(0);
    const backdrop = useDialogBackdrop(() => {
        if (!adding) dialog.current?.close();
    });

    async function submitTeams(teams: IAddTeamData[]) {
        await onAdd(teams);
        dialog.current?.close();
        notify(teams.length === 1 ? 'Team added.' : `${teams.length} teams added.`, 'success');
    }

    return (
        <>
            <button type="button" className={styles.openButton} onClick={() => dialog.current?.showModal()}>
                Parse Teams from Text
            </button>
            <dialog
                ref={dialog}
                className={styles.dialog}
                aria-labelledby="team-text-title"
                {...backdrop}
                onCancel={event => {
                    if (adding) event.preventDefault();
                }}
                onClose={() => setSession(session => session + 1)}
            >
                <Notifications key={session}>
                    <TeamTextDialogContent adding={adding} onAdd={submitTeams} close={() => dialog.current?.close()} />
                </Notifications>
            </dialog>
        </>
    );
}

function TeamTextDialogContent({ adding, onAdd, close }: TeamTextPreviewProps & { close: () => void }) {
    const notify = useContext(NotificationsContext);
    const [source, setSource] = useState('');
    const { teams, error } = useMemo(() => parseTeamText(source), [source]);

    async function addTeams() {
        if (adding) return;
        if (!teams?.length) {
            notify(errors[error ?? 'noRecords'], 'error');
            return;
        }

        try {
            await onAdd(teams.map(({ name, ip }) => ({ team_name: name, team_ip: ip })));
        } catch (error) {
            notify(teamRequestError(error, 'Could not add teams.'), 'error');
        }
    }

    return (
        <>
            <h1 id="team-text-title">Parse Teams from Text</h1>
            <div className={styles.columns}>
                <div className={styles.input}>
                    <textarea
                        id="team-text"
                        aria-label="Team data"
                        placeholder="Team data"
                        value={source}
                        onChange={event => setSource(event.target.value)}
                        disabled={adding}
                        aria-invalid={Boolean(error)}
                        spellCheck={false}
                    />
                </div>
                <table className={styles.preview}>
                    <thead>
                        <tr>
                            <th scope="col">Team ({teams?.length ?? 0})</th>
                            <th scope="col">IP</th>
                        </tr>
                    </thead>
                    <tbody>
                        {teams?.map(({ name, ip }, index) => (
                            <tr key={index}>
                                <td>{name}</td>
                                <td>{ip}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <div className="dialog-actions">
                <button type="button" disabled={adding} onClick={close}>
                    Cancel
                </button>
                <button
                    type="button"
                    disabled={adding}
                    aria-disabled={adding || !teams?.length}
                    onClick={addTeams}
                >
                    {adding ? 'Adding…' : 'Add'}
                </button>
            </div>
        </>
    );
}
