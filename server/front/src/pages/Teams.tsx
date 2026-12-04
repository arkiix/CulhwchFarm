import { NotificationsContext } from '../components/notifications/Notifications';
import {ReactComponent as DeleteButton} from '../assets/teams/delete.svg';
import TeamTextPreview from '../components/teams/TeamTextPreview';
import { teamRequestError } from '../components/teams/teamRequestError';
import styles from './Teams.module.css';
import { useContext, useEffect, useState } from 'react';
import { StoreContext } from '..';
import { observer } from 'mobx-react-lite';


function Teams() {
    const {teamsStore} = useContext(StoreContext);
    const notify = useContext(NotificationsContext);

    useEffect(() => {
        teamsStore.getTeams();
    }, [teamsStore]);

    const [genData, setGenData] = useState(() => {
        return {
            name_template: '',
            ip_template: '',
            start_num: '0',
            count_teams: 0
        }
    })

    const [addTeamData, setAddTeamData] = useState(() => {
        return {
            team_ip: '',
            team_name: ''
        }
    })

    const changeAddTeamData = (event: React.ChangeEvent<HTMLInputElement>) => {
        setAddTeamData(prev => {
            return {
                ...prev,
                [event.target.name]: event.target.value,
            }
        })
    };

    const changeGenerateTeamsData = (event: React.ChangeEvent<HTMLInputElement>) => {
        setGenData(prev => {
            return {
                ...prev,
                [event.target.name]: event.target.value,
            }
        })
    };

    async function generateTeams(event: React.FormEvent) {
        event.preventDefault();
        if (teamsStore.genTeamsLoading) return;

        try {
            const { listRefreshed } = await teamsStore.generateTeams(genData);
            notify('Teams generated.', 'success');
            if (!listRefreshed) notify('Could not refresh the team list.', 'error');
        } catch (error) {
            notify(teamRequestError(error, 'Could not generate teams.'), 'error');
        }
    };

    async function addTeam(event: React.FormEvent) {
        event.preventDefault();
        if (teamsStore.addTeamLoading) return;

        try {
            await teamsStore.addTeam(addTeamData);
            notify('Team added.', 'success');
        } catch (error) {
            notify(teamRequestError(error, 'Could not add team.'), 'error');
        }
    };

    return (
        <>
            <section id="teams">
                <div className={`container page-container ${styles.teams__container}`}>
                    <table className={styles.teams__table}>
                        <thead>
                            <tr>
                                <th>Team ({teamsStore.teams.length})</th>
                                <th>IP</th>
                                <th><button onClick={() => teamsStore.deleteTeams(null)} className={styles.delete__team__button_all}><DeleteButton /></button></th>
                            </tr>
                        </thead>
                        <tbody>
                            {
                                teamsStore.teams.map(function(item){
                                    return <tr key={item.team_id.toString()}>
                                        <td>{item.team_name}</td>
                                        <td>{item.team_ip}</td>
                                        <td><button onClick={() => teamsStore.deleteTeams(item.team_id)} className={styles.delete__team__button}><DeleteButton /></button></td>
                                    </tr>
                                })
                            }
                        </tbody>
                    </table>
                    <div className={styles.team__windows}>
                        <form className={styles.team__add} onSubmit={addTeam}>
                            <div className={styles.team__add__header}>
                                <h1>Add Team</h1>
                                <button type="submit" className={teamsStore.addTeamLoading ? styles.button__loading : ''} disabled={teamsStore.addTeamLoading}>
                                    {teamsStore.addTeamLoading ? <div className='button__loading__spinner'></div> : 'ADD'}
                                </button>
                            </div>
                            <div className={styles.team__add__input}>
                                <h2>Team</h2>
                                <input type="text" className={styles.team__name} placeholder="89cr3w" name="team_name" onChange={changeAddTeamData} required/>
                            </div>
                            <div className={styles.team__add__input}>
                                <h2>IP</h2>
                                <input type="text" className={styles.team__ip} placeholder="192.168.0.1" name="team_ip" onChange={changeAddTeamData} required/>
                            </div>
                        </form>
                        <form className={styles.team__generate} onSubmit={generateTeams}>
                            <div className={styles.team__add__header}>
                                <h1>Generate Teams</h1>
                                <button type="submit" className={teamsStore.genTeamsLoading ? styles.button__loading : ''} disabled={teamsStore.genTeamsLoading}>
                                    {teamsStore.genTeamsLoading ? <div className='button__loading__spinner'></div> : 'GEN'}
                                </button>
                            </div>
                            <div className={styles.team__add__row}>
                                <div className={styles.team__add__input}>
                                    <h2>Name template</h2>
                                    <input type="text" className={styles.team__name} placeholder="Team #$" name="name_template" onChange={changeGenerateTeamsData} required/>
                                </div>
                                <div className={styles.team__add__input_r}>
                                    <h2>Start with</h2>
                                    <input type="text" className={styles.team__ip} placeholder="0" name="start_num" onChange={changeGenerateTeamsData} required/>
                                </div>
                            </div>
                            <div className={styles.team__add__row}>
                                <div className={styles.team__add__input}>
                                    <h2>IP template</h2>
                                    <input type="text" className={styles.team__ip} placeholder="192.168.0.$" name="ip_template" onChange={changeGenerateTeamsData} required/>
                                </div>
                                <div className={styles.team__add__input_r}>
                                    <h2>Count</h2>
                                    <input type="number" className={styles.team__ip} placeholder="0" name="count_teams" onChange={changeGenerateTeamsData} required/>
                                </div>
                            </div>
                            <p>$ - template parameter</p>
                        </form>
                        <TeamTextPreview adding={teamsStore.addTeamLoading} onAdd={teamsStore.addTeams} />
                    </div>
                </div>
            </section>
        </>
    )
}

export default observer(Teams);
