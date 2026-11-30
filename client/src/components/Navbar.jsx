import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const NAV_LINKS = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/projects', label: 'Projects' },
  { to: '/clients', label: 'Clients' },
  { to: '/teams', label: 'Teams' },
  { to: '/milestones', label: 'Milestones' },
  { to: '/continuum', label: 'CONTINUUM' },
  { to: '/insight', label: 'INSIGHT' },
  { to: '/forecast', label: 'FORECAST' },
  { to: '/studio', label: 'Decision Studio' },
  { to: '/tasks', label: 'My Tasks' },
  { to: '/employees', label: 'Employees' },
];

function initials(name) {
  if (!name) return '?';
  return name
    .split(' ')
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

export default function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate('/login');
  }

  return (
    <nav className="navbar navbar-expand-lg navbar-dark orion-nav sticky-top">
      <div className="container">
        <Link className="navbar-brand orion-brand" to="/">
          <span className="orion-mark" aria-hidden="true" />
          ORION
          <span className="orion-tagline d-none d-xl-inline">
            Remember. Analyze. Predict. Decide.
          </span>
        </Link>
        <button
          className="navbar-toggler"
          type="button"
          data-bs-toggle="collapse"
          data-bs-target="#orionNav"
          aria-controls="orionNav"
          aria-expanded="false"
          aria-label="Toggle navigation"
        >
          <span className="navbar-toggler-icon" />
        </button>
        <div className="collapse navbar-collapse" id="orionNav">
          <ul className="navbar-nav me-auto">
            {NAV_LINKS.map((link) => (
              <li className="nav-item" key={link.to}>
                <NavLink className="nav-link" to={link.to} end={link.end}>
                  {link.label}
                </NavLink>
              </li>
            ))}
          </ul>
          {user && (
            <span className="orion-user-chip me-3">
              <span className="orion-avatar" aria-hidden="true">{initials(user.name)}</span>
              <span className="d-none d-sm-inline">{user.name}</span>
              <span className="badge bg-secondary">{user.role}</span>
            </span>
          )}
          <button className="btn btn-outline-light btn-sm" onClick={handleLogout}>
            Log out
          </button>
        </div>
      </div>
    </nav>
  );
}
