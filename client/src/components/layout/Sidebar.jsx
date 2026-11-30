import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

// Sidebar nav. Every item links to a route that exists — no decorative
// entries, no org selector (single-tenant build), no Reports route.
const MODULE_NAV = [
  { to: '/', label: 'Overview', module: null, icon: '◈', end: true },
];

const SECTIONS = [
  {
    heading: 'NEXUS — Operations',
    headingTo: '/projects',
    items: [
      { to: '/projects', label: 'Projects', icon: '▦' },
      { to: '/teams', label: 'Teams', icon: '⧉' },
      { to: '/employees', label: 'Employees', icon: '☺' },
      { to: '/clients', label: 'Clients', icon: '▣' },
      { to: '/milestones', label: 'Milestones', icon: '⚑' },
      { to: '/tasks', label: 'Tasks', icon: '✓' },
    ],
  },
  {
    heading: 'CONTINUUM — Knowledge',
    headingTo: '/continuum',
    items: [{ to: '/continuum', label: 'Institutional Memory', icon: '❖' }],
  },
  {
    heading: 'INSIGHT — Analytics',
    headingTo: '/insight',
    items: [{ to: '/insight', label: 'Analysis', icon: '▤' }],
  },
  {
    heading: 'FORECAST — Risk Intelligence',
    headingTo: '/forecast',
    items: [{ to: '/forecast', label: 'Predictions', icon: '◐' }],
  },
  {
    heading: 'CATALYST — Simulations',
    headingTo: '/studio',
    items: [{ to: '/studio', label: 'Decision Studio', icon: '⬢' }],
  },
  {
    heading: 'AI Assistants',
    headingTo: null,
    items: [
      { to: '/ai/mira', label: 'MIRA — Memory', icon: '✦' },
      { to: '/ai/leo', label: 'LEO — Analysis', icon: '✧' },
    ],
  },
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

export default function Sidebar({ onNavigate }) {
  const { user } = useAuth();

  return (
    <aside className="app-sidebar" aria-label="Primary navigation">
      <Link className="sidebar-brand" to="/" onClick={onNavigate}>
        <span className="orion-mark" aria-hidden="true" />
        <span className="sidebar-brand__text">
          <span className="sidebar-brand__name d-block">ORION</span>
          <span className="sidebar-brand__sub d-block">Organizational Intelligence</span>
        </span>
      </Link>

      <nav className="sidebar-nav">
        {MODULE_NAV.map((link) => (
          <NavLink key={link.to} className="sidebar-link" to={link.to} end={link.end} onClick={onNavigate}>
            <span className="sidebar-link__icon" aria-hidden="true">{link.icon}</span>
            <span className="sidebar-label">{link.label}</span>
          </NavLink>
        ))}

        {SECTIONS.map((section) => (
          <div key={section.heading}>
            <div className="sidebar-section">
              {section.headingTo ? (
                <Link to={section.headingTo} onClick={onNavigate}>{section.heading}</Link>
              ) : (
                section.heading
              )}
            </div>
            {section.items.map((link) => (
              <NavLink key={link.to} className="sidebar-link" to={link.to} onClick={onNavigate}>
                <span className="sidebar-link__icon" aria-hidden="true">{link.icon}</span>
                <span className="sidebar-label">{link.label}</span>
              </NavLink>
            ))}
          </div>
        ))}
      </nav>

      <div className="sidebar-footer">
        <NavLink className="sidebar-link" to="/settings" onClick={onNavigate}>
          <span className="sidebar-link__icon" aria-hidden="true">⚙</span>
          <span className="sidebar-label">Settings</span>
        </NavLink>
        <NavLink className="sidebar-link" to="/help" onClick={onNavigate}>
          <span className="sidebar-link__icon" aria-hidden="true">?</span>
          <span className="sidebar-label">Help</span>
        </NavLink>
        {user && (
          <Link className="sidebar-user" to="/settings" onClick={onNavigate}>
            <span className="orion-avatar" aria-hidden="true">{initials(user.name)}</span>
            <span className="sidebar-user__text">
              <span className="sidebar-user__name d-block">{user.name}</span>
              <span className="sidebar-user__role d-block">{user.role}</span>
            </span>
          </Link>
        )}
      </div>
    </aside>
  );
}
