import { Navigate } from 'react-router-dom';
import LoadingState from './LoadingState';
import { useAuth } from '../context/AuthContext';

// Blocks a page until the stored token has been checked, then redirects
// to /login when there is no signed-in user.
export default function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingState message="Checking sign-in…" />;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}
