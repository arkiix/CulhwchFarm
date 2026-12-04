import { createContext, PropsWithChildren, useCallback, useEffect, useRef, useState } from 'react';
import styles from './Notifications.module.css';

type NoticeKind = 'success' | 'error';
type Notify = (message: string, kind: NoticeKind) => void;

interface Notice {
    id: number;
    message: string;
    kind: NoticeKind;
}

const visibleLimit = 3;
const displayTime = 4000;
const exitTime = 240;

export const NotificationsContext = createContext<Notify>(() => {});

function Notification({ notice, dismiss }: { notice: Notice; dismiss: (id: number) => void }) {
    const [leaving, setLeaving] = useState(false);

    useEffect(() => {
        let removalTimer: number;
        const displayTimer = window.setTimeout(() => {
            setLeaving(true);
            removalTimer = window.setTimeout(() => dismiss(notice.id), exitTime);
        }, displayTime);

        return () => {
            window.clearTimeout(displayTimer);
            window.clearTimeout(removalTimer);
        };
    }, [notice.id, dismiss]);

    return (
        <div className={leaving ? `${styles.entry} ${styles.leaving}` : styles.entry}>
            <div className={styles.clip}>
                <p
                    className={`${styles.notice} ${styles[notice.kind]}`}
                    onClick={() => dismiss(notice.id)}
                >
                    {notice.message}
                </p>
            </div>
        </div>
    );
}

export default function Notifications({ children }: PropsWithChildren) {
    const [notices, setNotices] = useState<Notice[]>([]);
    const nextId = useRef(0);

    const notify = useCallback<Notify>((message, kind) => {
        const notice = { id: ++nextId.current, message, kind };
        setNotices(current => [...current, notice]);
    }, []);

    const dismiss = useCallback((id: number) => {
        setNotices(current => current.filter(notice => notice.id !== id));
    }, []);

    return (
        <NotificationsContext.Provider value={notify}>
            {children}
            <div className={styles.stack} role="log" aria-label="Notifications">
                {notices.slice(0, visibleLimit).map(notice => (
                    <Notification key={notice.id} notice={notice} dismiss={dismiss} />
                ))}
            </div>
        </NotificationsContext.Provider>
    );
}
