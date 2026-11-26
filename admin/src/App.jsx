import { useEffect } from 'react';
import { userStore } from './stores';
import { watchSession } from './lib/session';
import ResetPassword from './pages/auth/ResetPassword';
import './App.css';
import ClubLayout from './components/club/ClubLayout';
import { clubBase } from './lib/clubRoute';
import Login from './pages/auth/login/Login';
import Home from './pages/home/Home';
import FailLogin from './pages/auth/failLogin/FailLogin';
import { Route, BrowserRouter as Router, Routes } from 'react-router-dom';

function Panel() {
  useEffect(watchSession, []);
  const identity = userStore(state => state.user.user?.id);
  return (
    <div>
      <Router basename={clubBase || '/'}>
        <ClubLayout>
        <Routes>
          <Route
            exact
            path='/login'
            element={<Login />}
          />

          <Route
            exact
            path='*'
            element={<Home key={identity || 'public'} />}
          />

          <Route
            exact
            path='/failLogin'
            element={<FailLogin />}
          />
        </Routes>
        </ClubLayout>
      </Router>
    </div>
  );
}

export default function App() {
  return location.pathname.replace(/\/$/, '') === clubBase + '/restablecer-clave' ? <ResetPassword /> : <Panel />;
}
