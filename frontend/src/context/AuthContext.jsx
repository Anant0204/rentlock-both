import { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import { authService } from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('pm_user');
    return saved ? JSON.parse(saved) : null;
  });
  const [loading, setLoading] = useState(false);
  const isLoggingOutRef = useRef(false);

  const login = useCallback(async (email, password, role) => {
    setLoading(true);
    try {
      const { user: userData, token, refreshToken } = await authService.login(email, password, role);
      localStorage.setItem('pm_user', JSON.stringify(userData));
      localStorage.setItem('pm_token', token);
      if (refreshToken) {
        localStorage.setItem('pm_refresh_token', refreshToken);
      }
      setUser(userData);
      return userData;
    } finally {
      setLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    if (isLoggingOutRef.current) return;
    isLoggingOutRef.current = true;
    try {
      await authService.logout();
    } catch {
      // ignore
    } finally {
      localStorage.removeItem('pm_user');
      localStorage.removeItem('pm_token');
      localStorage.removeItem('pm_refresh_token');
      setUser(null);
      isLoggingOutRef.current = false;
    }
  }, []);

  const switchRole = useCallback(async (role) => {
    return login('', '', role);
  }, [login]);

  useEffect(() => {
    const handleSessionExpired = () => {
      if (isLoggingOutRef.current) return;
      logout();
    };

    const handleStorageChange = (e) => {
      if (e.key === 'pm_token' && !e.newValue) {
        setUser(null);
      } else if (e.key === 'pm_user' && e.newValue) {
        try {
          setUser(JSON.parse(e.newValue));
        } catch {}
      }
    };

    window.addEventListener('auth:session-expired', handleSessionExpired);
    window.addEventListener('storage', handleStorageChange);
    return () => {
      window.removeEventListener('auth:session-expired', handleSessionExpired);
      window.removeEventListener('storage', handleStorageChange);
    };
  }, [logout]);

  return (
    <AuthContext.Provider value={{ user, login, logout, switchRole, loading, isAuthenticated: !!user }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
};

export default AuthContext;
