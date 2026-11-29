import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

// Blocks a page until the stored token has been checked, then redirects
// to /login when there is no signed-in user.
export default function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="container py-5 text-muted">Checking sign-in…</div>;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}
