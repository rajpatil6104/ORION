import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import PageHeader from '../components/PageHeader';
import LoadingState from '../components/LoadingState';

// Settings contains ONLY settings that are actually implemented:
// theme (dark/light, persisted), profile info from /auth/me, sign-out.
// Nothing decorative, no options that do nothing.
export default function Settings() {
  const { user, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .me()
      .then(setProfile)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  function handleLogout() {
    logout();
    navigate('/login');
  }

  if (loading) return <LoadingState message="Loading settings…" />;

  const shown = profile || user;

  return (
    <div>
      <PageHeader
        eyebrow="Workspace"
        title="Settings"
        subtitle="Only settings that actually work are listed here."
      />

      {error && <div className="alert alert-danger">{error}</div>}

      <div className="card mb-3">
        <div className="card-body">
          <h2 className="h5">Appearance</h2>
          <p className="text-muted small">
            Dark is the default. Your choice is saved in this browser and applies on your next visit.
          </p>
          <div className="d-flex gap-2" role="group" aria-label="Theme">
            <button
              type="button"
              className={`btn ${theme === 'dark' ? 'btn-primary' : 'btn-outline-secondary'}`}
              onClick={() => setTheme('dark')}
              aria-pressed={theme === 'dark'}
            >
              Dark
            </button>
            <button
              type="button"
              className={`btn ${theme === 'light' ? 'btn-primary' : 'btn-outline-secondary'}`}
              onClick={() => setTheme('light')}
              aria-pressed={theme === 'light'}
            >
              Light
            </button>
          </div>
        </div>
      </div>

      <div className="card mb-3">
        <div className="card-body">
          <h2 className="h5">Profile</h2>
          {shown ? (
            <dl className="mb-0">
              <dt>Name</dt>
              <dd>{shown.name}</dd>
              <dt>Email</dt>
              <dd>{shown.email}</dd>
              <dt>Role</dt>
              <dd style={{ textTransform: 'capitalize' }}>{shown.role}</dd>
              {shown.employeeId && (
                <>
                  <dt>Linked employee record</dt>
                  <dd>{shown.employeeId}</dd>
                </>
              )}
            </dl>
          ) : (
            <p className="text-muted mb-0">Could not load your profile.</p>
          )}
          <p className="small text-muted mt-3 mb-0">
            Profile details are managed by an admin — there is no self-service edit here yet.
          </p>
        </div>
      </div>

      <div className="card">
        <div className="card-body">
          <h2 className="h5">Session</h2>
          <p className="text-muted small">Sign out of ORION on this browser.</p>
          <button className="btn btn-outline-danger" type="button" onClick={handleLogout}>
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
