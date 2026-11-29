import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate('/login');
  }

  return (
    <nav className="navbar navbar-expand-lg navbar-dark bg-dark mb-4">
      <div className="container">
        <Link className="navbar-brand fw-bold" to="/">
          ORION
          <span className="fw-normal text-secondary ms-2 small d-none d-md-inline">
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
            <li className="nav-item">
              <NavLink className="nav-link" to="/">Dashboard</NavLink>
            </li>
            <li className="nav-item">
              <NavLink className="nav-link" to="/projects">Projects</NavLink>
            </li>
            <li className="nav-item">
              <NavLink className="nav-link" to="/continuum">CONTINUUM</NavLink>
            </li>
            <li className="nav-item">
              <NavLink className="nav-link" to="/insight">INSIGHT</NavLink>
            </li>
            <li className="nav-item">
              <NavLink className="nav-link" to="/forecast">FORECAST</NavLink>
            </li>
            <li className="nav-item">
              <NavLink className="nav-link" to="/studio">Decision Studio</NavLink>
            </li>
            <li className="nav-item">
              <NavLink className="nav-link" to="/tasks">My Tasks</NavLink>
            </li>
            <li className="nav-item">
              <NavLink className="nav-link" to="/employees">Employees</NavLink>
            </li>
          </ul>
          {user && (
            <span className="navbar-text me-3">
              {user.name} <span className="badge bg-secondary ms-1">{user.role}</span>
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
