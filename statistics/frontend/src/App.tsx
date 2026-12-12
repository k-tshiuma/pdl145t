import { useState } from 'react';
import Dashboard from './components/Dashboard';
import Login from './components/Login';
import { logout } from './services/api';

function readInitialUser() {
  const token = localStorage.getItem('token');
  const userData = localStorage.getItem('user');
  if (!token || !userData) return null;
  try {
    return JSON.parse(userData);
  } catch {
    return {};
  }
}

function App() {
  const [user, setUser] = useState<any>(() => readInitialUser());
  const isAuthenticated = user !== null;

  if (!isAuthenticated) {
    return (
      <Login
        onLogin={() => {
          try {
            setUser(JSON.parse(localStorage.getItem('user') || '{}'));
          } catch {
            setUser({});
          }
        }}
      />
    );
  }

  return <Dashboard user={user} onLogout={logout} />;
}

export default App;
