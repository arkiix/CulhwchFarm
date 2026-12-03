import {useContext} from 'react';
import {Navigate, Route, Routes} from 'react-router-dom';
import FlagsPage from "./pages/Flags";
import LoginPage from "./pages/Login";
import Teams from './pages/Teams';
import { StoreContext } from '.';
import { observer } from 'mobx-react-lite';
import Settings from './pages/Settings';
import Logs from './pages/Logs';
import Navigation from './components/navigation/Navigation';
import Notifications from './components/notifications/Notifications';

function App() {
  const {authStore} = useContext(StoreContext);

  return (
    <Notifications>
      <Navigation />
      <Routes>
        {!authStore.isAuth && <Route path="/login" element={ <LoginPage /> } /> }
        {authStore.isAuth && <Route path="/login" element={ <Navigate to="/" /> } /> }
        {authStore.isAuth && <Route path="/" element={ <FlagsPage /> } /> }
        {authStore.isAuth && <Route path="/teams" element={ <Teams /> } /> }
        {authStore.isAuth && <Route path="/settings" element={ <Settings /> } /> }
        {authStore.isAuth && <Route path="/logs" element={ <Logs /> } /> }
        {!authStore.isAuth && <Route path="*" element={ <Navigate to="/login" /> } /> }
        {authStore.isAuth && <Route path='*' element={<Navigate to="/" />} /> }
      </Routes>
    </Notifications>
  );
}

export default observer(App);
