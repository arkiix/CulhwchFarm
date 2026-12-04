import styles from './Settings.module.css';
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { StoreContext } from '..';
import { observer } from 'mobx-react-lite';
import { configure } from "mobx"
import { getTheme, setTheme, Theme } from '../theme';
import { IScriptVersion } from '../models/settings';
import LogsService from '../api/logsService';
import { NotificationsContext } from '../components/notifications/Notifications';
import { useDialogBackdrop } from '../components/useDialogBackdrop';
import { isAxiosError } from 'axios';

configure({
    enforceActions: "never",
})

const protocolPlaceholderText = {
    loading: 'Loading protocol parameters…',
    loaded: 'The selected protocol has no parameters.',
    failed: 'Could not load protocol parameters.',
};

const relativeTime = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const dateFormat = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit', month: '2-digit', year: '2-digit'
});
const timeFormat = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
function scriptVersionLabel(script: IScriptVersion, now: number) {
    if (!script.script_hash || !script.updated_at) return '';

    const updatedAt = new Date(script.updated_at);
    const seconds = Math.max(0, Math.floor((now - updatedAt.getTime()) / 1000));
    let updated;
    if (seconds < 60) {
        updated = relativeTime.format(-seconds, 'second');
    } else if (seconds < 3600) {
        updated = relativeTime.format(-Math.floor(seconds / 60), 'minute');
    } else {
        updated = `${dateFormat.format(updatedAt).replace(/\//g, '.')} ${timeFormat.format(updatedAt)}`;
    }

    return ` (${updated} · ${script.script_hash.slice(0, 8)})`;
}

function styleProtocolOptions(select: HTMLSelectElement) {
    if (!window.CSS?.supports('appearance: base-select') || !window.CSS.supports('selector(::picker(select))')) return;

    // React 18 expects plain text in an option, so enhance the native content after it renders.
    for (const option of Array.from(select.options)) {
        const version = option.dataset.version;
        if (!version || option.lastElementChild?.textContent === version) continue;

        const name = (option.textContent ?? '').slice(0, -version.length);
        const details = document.createElement('span');
        details.className = styles.settings__script_version;
        details.textContent = version;
        option.replaceChildren(name, details);
    }

    let button = select.querySelector('button');
    if (!button) {
        button = document.createElement('button');
        button.type = 'button';
        button.className = styles.protocol__button;
        select.prepend(button);
    }

    const selected = select.selectedOptions[0];
    if (selected && button.textContent !== selected.textContent) {
        button.replaceChildren(...Array.from(selected.childNodes, node => node.cloneNode(true)));
    }
}

function Settings() {
    const {settingsStore, flagsStore} = useContext(StoreContext);
    const notify = useContext(NotificationsContext);
    const [now, setNow] = useState(Date.now);
    const [clearLogsLoading, setClearLogsLoading] = useState(false);
    const [clearTarget, setClearTarget] = useState<'logs' | 'flags' | null>(null);
    const clearDialog = useRef<HTMLDialogElement>(null);
    const clearDialogBackdrop = useDialogBackdrop(closeClearDialog);
    const protocolSelect = useRef<HTMLSelectElement>(null);
    const reportedParamsFailure = useRef<number | null>(null);
    const logsMaxMiB = settingsStore.settings.logs_max_mib ?? 256;
    const protocolId = settingsStore.settings.system_protocol_id ?? 0;
    const protocols = settingsStore.protocols;
    const {protocolParams, protocolParamsStatus} = settingsStore;
    const showProtocolParams = Boolean(protocolId) && protocolParams.length > 0;
    const loadingProtocolParams = Boolean(protocolId) && protocolParamsStatus === 'loading';

    useLayoutEffect(() => {
        if (protocolSelect.current) styleProtocolOptions(protocolSelect.current);
    }, [protocols, protocolId, now]);

    useEffect(() => {
        let timeout: number;
        let active = true;

        async function refreshScripts(preserveDraft = false) {
            const requests = [
                settingsStore.getProtocols(preserveDraft), settingsStore.getValidators(preserveDraft)
            ];
            if (!preserveDraft) requests.push(settingsStore.getSettings());
            await Promise.allSettled(requests);

            if (active) {
                setNow(Date.now());
                timeout = window.setTimeout(() => refreshScripts(true), 5000);
            }
        }

        void refreshScripts();
        return () => {
            active = false;
            window.clearTimeout(timeout);
        };
    }, [settingsStore]);

    useEffect(() => {
        if (clearTarget && !clearDialog.current?.open) clearDialog.current?.showModal();
    }, [clearTarget]);

    useEffect(() => {
        if (reportedParamsFailure.current !== protocolId || protocolParamsStatus === 'loaded') {
            reportedParamsFailure.current = null;
        }
        if (protocolId && !showProtocolParams && protocolParamsStatus === 'failed' && reportedParamsFailure.current === null) {
            reportedParamsFailure.current = protocolId;
            notify(protocolPlaceholderText.failed, 'error');
        }
    }, [notify, protocolId, protocolParamsStatus, showProtocolParams]);

    const changeSettingsData = (event: React.ChangeEvent<HTMLInputElement>) => {
        let curSettings = settingsStore.settings;

        let new_value = event.target.value;
        if (/^[0-9]+$/.test(new_value) && event.target.name !== "regex_flag_format")
            curSettings[event.target.name] = Number(new_value)
        else
            curSettings[event.target.name] = new_value

        settingsStore.setSettings(curSettings);
    };
    
    const changeSelectData = (event: React.ChangeEvent<HTMLSelectElement>) => {
        let curSettings = settingsStore.settings;
        curSettings[event.target.name] = Number(event.target.value);
        settingsStore.setSettings(curSettings);
        void settingsStore.getProtocolParams().catch(() => {});
    };
    
    const changeParamValue = (event: React.ChangeEvent<HTMLInputElement>) => {
        let curParamsSettings = settingsStore.protocolParams;
        curParamsSettings[Number(event.target.name.split('_')[2])].protocol_param_value = event.target.value;
        settingsStore.setProtocolParams(curParamsSettings);
    };
    
    const changeValidateActive = (event: React.ChangeEvent<HTMLInputElement>) => {
        let curSettings = settingsStore.validators;
        curSettings[Number(event.target.name)].validator_is_active = event.target.checked;
        settingsStore.setValidators(curSettings);
    };
    
    const changeValidateParam = (event: React.ChangeEvent<HTMLInputElement>) => {
        let curSettings = settingsStore.validators;
        const [validatorIdx, paramIdx] = event.target.name.split('__').map((idx: String) => Number(idx.split('_')[1]));
        curSettings[validatorIdx].validator_params[paramIdx].validator_param_value = event.target.value;

        settingsStore.setValidators(curSettings);
    };

    function closeClearDialog() {
        clearDialog.current?.close();
        setClearTarget(null);
    }

    async function confirmClear() {
        if (!clearTarget || !clearDialog.current?.open) return;
        closeClearDialog();

        const clearingLogs = clearTarget === 'logs';
        if (clearingLogs) setClearLogsLoading(true);
        try {
            await (clearingLogs ? LogsService.clear_logs() : flagsStore.clearFlags());
            notify(clearingLogs ? 'Logs cleared.' : 'Flags and exploits cleared.', 'success');
        } catch {
            notify(clearingLogs ? 'Could not clear logs.' : 'Could not finish clearing flags and exploits.', 'error');
        } finally {
            if (clearingLogs) setClearLogsLoading(false);
        }
    }

    async function updateSettings(event: React.FormEvent) {
        event.preventDefault();
        if (settingsStore.updateSettingsLoading) return;

        try {
            await settingsStore.updateSettings();
            notify('Settings saved.', 'success');
        } catch (error) {
            const response = isAxiosError<{error_code: string; message?: string}>(error)
                ? error.response?.data
                : undefined;
            const message = response?.error_code === 'InvalidScriptParameters' ? response.message : undefined;
            notify(message ?? 'Could not save settings.', 'error');
        }
    }
    
    return (
        <>
            <section id="settings">
                <form className={`page-container ${styles.settings__form}`} onSubmit={updateSettings}>
                    <section className={`${styles.settings__panel} ${styles.game}`} aria-labelledby="game-settings-title" tabIndex={0}>
                        <h1 id="game-settings-title">Game</h1>
                        <label className={styles.settings__input}>
                            Regex Flag Format
                            <input type="text" name="regex_flag_format" placeholder="[A-Z0-9]{31}=" onChange={changeSettingsData} value={settingsStore.settings.regex_flag_format} required/>
                        </label>
                        <label className={styles.settings__input}>
                            System protocol
                            <select className={styles.protocol__select} ref={protocolSelect} name="system_protocol_id"
                                onChange={changeSelectData} value={protocolId}>
                                <option value="0">No protocol selected</option>
                                {protocols.map(item => {
                                    const version = scriptVersionLabel(item, now);
                                    return <option value={item.protocol_id} key={item.protocol_id} data-version={version}>
                                        {item.protocol_name + version}
                                    </option>;
                                })}
                            </select>
                        </label>
                        <div className={styles.settings__row}>
                            <label className={styles.settings__input}>
                                Submit Limit
                                <input type="number" name="submit_flag_limit" placeholder="50" onChange={changeSettingsData} value={settingsStore.settings.submit_flag_limit} required/>
                            </label>
                            <label className={styles.settings__input}>
                                Submit Period
                                <input type="number" name="submit_period" placeholder="5" onChange={changeSettingsData} value={settingsStore.settings.submit_period} required/>
                            </label>
                            <label className={styles.settings__input}>
                                Flag Lifetime
                                <input type="number" name="flag_lifetime" placeholder="300" onChange={changeSettingsData} value={settingsStore.settings.flag_lifetime} required/>
                            </label>
                            <label className={styles.settings__input}>
                                Round Length
                                <input type="number" name="round_length" placeholder="120" onChange={changeSettingsData} value={settingsStore.settings.round_length} required/>
                            </label>
                        </div>
                        <h2>Protocol Settings</h2>
                        {showProtocolParams ? protocolParams.map((param, paramIdx) => (
                            <label className={styles.settings__input} key={param.protocol_param_id}>
                                {param.protocol_param_name}
                                <input type="text" name={`protocol_param_${paramIdx}`} onChange={changeParamValue} value={param.protocol_param_value ?? ''}/>
                            </label>
                        )) : (
                            <div className={styles.protocol__placeholder} role={loadingProtocolParams ? 'status' : undefined}>
                                {protocolId ? protocolPlaceholderText[protocolParamsStatus] : 'No protocol selected'}
                            </div>
                        )}
                    </section>

                    <section className={`${styles.settings__panel} ${styles.validators}`} aria-labelledby="validators-settings-title" tabIndex={0}>
                        <h1 id="validators-settings-title">Validators</h1>
                        {settingsStore.validators.map((validator, validatorIdx) => (
                            <div className={styles.settings__validator} key={validator.validator_id}>
                                <label className={styles.settings__validator__header}>
                                    <span>
                                        {validator.validator_name}
                                        <span className={styles.settings__script_version}>{scriptVersionLabel(validator, now)}</span>
                                    </span>
                                    <input type="checkbox" name={String(validatorIdx)} aria-label={validator.validator_name} onChange={changeValidateActive} checked={validator.validator_is_active}/>
                                </label>
                                {validator.validator_is_active && validator.validator_params.map((param, paramIdx) => (
                                    <label className={styles.settings__input} key={param.validator_param_id}>
                                        {param.validator_param_name}
                                        <input type="text" name={`validator_${validatorIdx}__param_${paramIdx}`} onChange={changeValidateParam} value={param.validator_param_value ?? ''}/>
                                    </label>
                                ))}
                            </div>
                        ))}
                    </section>

                    <section className={`${styles.settings__panel} ${styles.app}`} aria-labelledby="app-settings-title" tabIndex={0}>
                        <h1 id="app-settings-title">App</h1>
                        <div className={styles.log_limit__label}>
                            <label htmlFor="logs-max-mib">Maximum log size</label>
                            <output htmlFor="logs-max-mib">{logsMaxMiB} MiB</output>
                        </div>
                        <input id="logs-max-mib" className={styles.log_limit__slider} name="logs_max_mib" type="range"
                            min={16} max={4096} step={16} value={logsMaxMiB}
                            aria-valuetext={`${logsMaxMiB} MiB`} onChange={changeSettingsData} />
                        <div className={styles.theme__setting}>
                            <label htmlFor="theme">Theme</label>
                            <select id="theme" defaultValue={getTheme()} onChange={event => setTheme(event.target.value as Theme)}>
                                <option value="system">System</option>
                                <option value="light">Light</option>
                                <option value="dark">Dark</option>
                            </select>
                        </div>
                        <div className={styles.app__actions}>
                            <button type="button" className={clearLogsLoading ? styles.button__loading : ''}
                                aria-haspopup="dialog" onClick={() => setClearTarget('logs')} disabled={clearLogsLoading}>
                                {clearLogsLoading ? 'Clearing logs…' : 'Clear logs'}
                            </button>
                            <button type="button" className={flagsStore.deleteFlagsLoading ? styles.button__loading : ''}
                                aria-haspopup="dialog" onClick={() => setClearTarget('flags')} disabled={flagsStore.deleteFlagsLoading}>
                                {flagsStore.deleteFlagsLoading ? 'Clearing flags…' : 'Clear flags'}
                            </button>
                        </div>
                    </section>
                    <button type="submit" className={`${styles.update} ${settingsStore.updateSettingsLoading ? styles.button__loading : ''}`} disabled={settingsStore.updateSettingsLoading}>
                        {settingsStore.updateSettingsLoading ? <div className='button__loading__spinner'></div> : 'Update'}
                    </button>
                </form>
            </section>
            <dialog ref={clearDialog} className={styles.clear__dialog}
                aria-labelledby="clear-settings-title" aria-describedby="clear-settings-description"
                {...clearDialogBackdrop}
                onCancel={() => setClearTarget(null)}>
                <h2 id="clear-settings-title">{clearTarget === 'flags' ? 'Clear flags?' : 'Clear logs?'}</h2>
                <p id="clear-settings-description">
                    {clearTarget === 'flags' ? 'This will permanently delete the flags and exploits.' : 'This will permanently delete all logs.'}
                </p>
                <div className="dialog-actions">
                    <button type="button" onClick={closeClearDialog}>Cancel</button>
                    <button type="button" onClick={confirmClear}>{clearTarget === 'flags' ? 'Clear flags' : 'Clear logs'}</button>
                </div>
            </dialog>
        </>
    )
}

export default observer(Settings);
