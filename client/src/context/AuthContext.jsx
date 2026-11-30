import { createContext, useContext, useEffect, useState } from 'react';
import api from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('orion_user')) || null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(true);

  // On load, verify the stored token is still valid.
  useEffect(() => {
    const token = localStorage.getItem('orion_token');
    if (!token) {
      setLoading(false);
      return;
    }
    api
      .me()
      .then((u) => setUser(u))
      .catch(() => {
        localStorage.removeItem('orion_token');
        localStorage.removeItem('orion_user');
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  function saveSession({ user: u, token }) {
    localStorage.setItem('orion_token', token);
    localStorage.setItem('orion_user', JSON.stringify(u));
    setUser(u);
  }

  async function login(email, password) {
    const data = await api.login({ email, password });
    saveSession(data);
    return data.user;
  }

  async function register(name, email, password) {
    // No role is sent: the server always creates 'employee' accounts
    // (P0 fix — self-registration used to accept a role from the client).
    const data = await api.register({ name, email, password });
    saveSession(data);
    return data.user;
  }

  function logout() {
    localStorage.removeItem('orion_token');
    localStorage.removeItem('orion_user');
    setUser(null);
  }

  const canManage = user && (user.role === 'admin' || user.role === 'manager');

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, canManage }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
