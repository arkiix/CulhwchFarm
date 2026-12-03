import { useContext } from 'react';
import { StoreContext } from '../..';
import { observer } from 'mobx-react-lite';
import styles from "./Navigation.module.css"
import { Link, matchPath, useLocation, useNavigate } from 'react-router-dom';
import clientService from '../../api/clientService';
import {ReactComponent as DownloadIcon} from '../../assets/navigation/download.svg';

const pages = [
    { path: '/', title: 'Flags' },
    { path: '/teams', title: 'Teams' },
    { path: '/settings', title: 'Settings' },
    { path: '/logs', title: 'Logs' }
];

function Navigation() {
    const {authStore} = useContext(StoreContext);
    const {pathname} = useLocation();
    const navigate = useNavigate();

    function onLogout() {
        authStore.logout();
        navigate('/login', { replace: true });
    };

    async function downloadClient() {
        try {
            await clientService.get_client();
        } catch (error: any) {
            throw error.response;
        }
    };
    
    return (
        <header id="header" className={styles.header}>
            <div className="container">
                <div className={styles.nav}>
                    <div className={styles.brand}>
                        <img src={`${process.env.PUBLIC_URL}/favicon.ico`} alt="" width={64} height={64} />
                        <span>Culhwch<br />Farm</span>
                    </div>
                    { authStore.isAuth &&
                        <div className={styles.nav__menu} id="menu">
                            <ul className={styles.nav__pages}>
                                {pages.map(({path, title}) => {
                                    const isActive = Boolean(matchPath(path, pathname));
                                    return (
                                        <li key={path}>
                                            <Link to={path} aria-current={isActive ? 'page' : undefined}
                                                className={isActive ? styles.nav__page_active : styles.nav__page}>
                                                {title}
                                            </Link>
                                        </li>
                                    );
                                })}
                            </ul>
                            <button className={styles.client__button} onClick={downloadClient}>
                                <DownloadIcon />
                                <div>Client</div>
                            </button>
                            <button className={styles.logout__button} onClick={onLogout}>Logout</button>
                        </div>
                    }
                </div>
            </div>
        </header>
    );
}

export default observer(Navigation);
