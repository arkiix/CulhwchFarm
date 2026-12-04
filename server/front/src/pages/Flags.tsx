import { isAxiosError } from 'axios';
import { observer } from 'mobx-react-lite';
import {ReactComponent as SwitchGraphIcon} from '../assets/flags/switch_graph.svg';
import FlagsArea from "../components/flags/Area";
import FlagsDoughnut from "../components/flags/Doughnut";
import styles from './Flags.module.css';
import { useCallback, useContext, useEffect, useState } from 'react';
import { StoreContext } from '..';
import FlagsService from '../api/flagsService';
import { NotificationsContext } from '../components/notifications/Notifications';

const noFlagsMessage = 'No flags found. Check the text or the regular expression in Settings.';

function Flags() {
    const {flagsStore} = useContext(StoreContext);
    const notify = useContext(NotificationsContext);
    const [manualFlag, setManualFlag] = useState('');
    const [preview, setPreview] = useState<{text: string; count: number | null}>();
    const checkingFlags = Boolean(manualFlag) && preview?.text !== manualFlag;
    const flagCount = manualFlag ? (checkingFlags ? null : preview?.count) : 0;
    const submitBlocked = checkingFlags || flagsStore.submitFlagLoading;

    const updatePageData = useCallback(() => {
        flagsStore.getFlags();
        flagsStore.getFlagsInfo();
        flagsStore.getSploits();
    }, [flagsStore]);

    useEffect(() => {
        updatePageData();
        const interval = setInterval(updatePageData, 3000);
        return () => clearInterval(interval);
    }, [updatePageData]);

    useEffect(() => {
        if (!manualFlag) return;

        let current = true;
        const timeout = window.setTimeout(async () => {
            let count = null;
            try {
                const response = await FlagsService.preview_manual_flags(manualFlag);
                count = response?.data.count ?? null;
            } catch {
                // A failed preview still allows submission and server-side validation.
            }
            if (current) setPreview({text: manualFlag, count});
        }, 180);

        return () => {
            current = false;
            window.clearTimeout(timeout);
        };
    }, [manualFlag]);

    async function submitManualFlag(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (submitBlocked) return;
        if (flagCount === 0) {
            notify(noFlagsMessage, 'error');
            return;
        }

        try {
            await flagsStore.submitFlag(manualFlag);
        } catch (error) {
            const errorCode = isAxiosError<{error_code?: string}>(error) ? error.response?.data.error_code : undefined;
            if (errorCode === 'FlagsNotFound') {
                setPreview(current => current?.text === manualFlag ? {text: manualFlag, count: 0} : current);
                notify(noFlagsMessage, 'error');
            } else {
                notify('Could not submit flags.', 'error');
            }
        }
    }

    function changeGraph () {
        flagsStore.setGraph();
    }

    const changeSelectData = (event: React.ChangeEvent<HTMLSelectElement>) => {
        let sploitId = parseInt(event.target.value);

        flagsStore.setSploitId(isNaN(sploitId) ? null : sploitId);
        updatePageData();
    };
                                    
    return (
        <>
            <section id="flags">
                <div className={`container page-container ${styles.flags}`}>
                    <div className={styles.flags__windows}>
                        <div className={styles.flags__info}>
                            <div className={styles.flags__info__content}>
                                <h1>Info</h1>
                                <div className={styles.flags__info__metrics}>
                                    <p>Total flags: {flagsStore.flagsInfo.total_flags}</p>
                                    <p>Last 10 minutes: {flagsStore.flagsInfo.latest_flags}</p>
                                    <p>Last round: {flagsStore.flagsInfo.rounds_info ? flagsStore.flagsInfo.rounds_info[flagsStore.flagsInfo.rounds_info.length - 2] : 0}</p>
                                    <br />
                                    <p>Exploits: {flagsStore.flagsInfo.exploits}</p>
                                </div>
                                <div className={styles.flags__control}>
                                    <select className={styles.exploit__select} onChange={changeSelectData} value={String(flagsStore.sploitId)}>
                                        <option>All</option>
                                        {
                                            flagsStore.sploits.map(function(item){
                                                return <option value={item.sploit_id} key={item.sploit_id}>{item.sploit_name}</option>
                                            })
                                        }
                                    </select>
                                    <button className={styles.switch__graph} onClick={changeGraph}><SwitchGraphIcon /></button>
                                </div>
                            </div>
                            {flagsStore.graph === 1 && <div className={styles.flags__doughnut}>
                                <FlagsDoughnut />
                            </div>}
                            {flagsStore.graph === 2 && <div className={styles.flags__area}>
                                <FlagsArea />
                            </div>}
                        </div>
                        <form className={styles.flags__submit} onSubmit={submitManualFlag}>
                            <div className={styles.flags__submit__header}>
                                <h1>Manual check</h1>
                                <button
                                    type="submit"
                                    className={flagsStore.submitFlagLoading ? styles.button__loading : ''}
                                    disabled={submitBlocked}
                                    aria-disabled={submitBlocked || flagCount === 0}
                                    aria-label="Submit"
                                    aria-describedby="manual-flag-count"
                                >
                                    {flagsStore.submitFlagLoading
                                        ? <span className="button__loading__spinner" />
                                        : <span className={styles.submit__label}>Submit</span>}
                                    <span id="manual-flag-count" className={styles.flag__count} aria-live="polite">
                                        {flagCount ?? (checkingFlags ? '…' : '—')} flags
                                    </span>
                                </button>
                            </div>
                            <textarea
                                aria-label="Manual check"
                                value={manualFlag}
                                onChange={event => {
                                    setManualFlag(event.target.value);
                                    setPreview(undefined);
                                }}
                                spellCheck={false}
                            />
                        </form>
                    </div>
                    <table className={styles.flags__table}>
                        <thead>
                            <tr>
                                <th>Sploit</th>
                                <th>Team</th>
                                <th>Flag</th>
                                <th>Time</th>
                                <th>Status</th>
                                <th>Response</th>
                            </tr>
                        </thead>
                        <tbody>
                            {
                                flagsStore.flags.map(function(item, i){
                                    return <tr key={i.toString()}>
                                        <td>{item.sploit_name}</td>
                                        <td>{item.team_name}</td>
                                        <td>{item.flag}</td>
                                        <td>{item.create_dt}</td>
                                        <td>{item.status_name}</td>
                                        <td>{item.response}</td>
                                    </tr>
                                })
                            }
                        </tbody>
                    </table>
                </div>
            </section>
        </>
    )
}

export default observer(Flags);
