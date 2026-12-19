import { Outlet, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function AuthLayout() {
  const { isAuthenticated, user } = useAuth();

  if (isAuthenticated) {
    if (user?.role === 'tenant') return <Navigate to="/tenant/home" replace />;
    if (user?.role === 'owner') return <Navigate to="/owner/properties" replace />;
    return <Navigate to="/dashboard" replace />;
  }

  return <Outlet />;
}
