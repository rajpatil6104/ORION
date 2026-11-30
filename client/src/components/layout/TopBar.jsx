import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import GlobalSearch from '../GlobalSearch';
import NotificationsPanel from '../NotificationsPanel';

const TITLES = {
  '/': 'Overview',
  '/projects': 'Projects',
  '/clients': 'Clients',
  '/teams': 'Teams',
  '/milestones': 'Milestones',
  '/continuum': 'CONTINUUM — Institutional Memory',
  '/continuum/search': 'Search CONTINUUM',
  '/insight': 'INSIGHT — Analytics',
  '/forecast': 'FORECAST — Risk Intelligence',
  '/studio': 'Decision Studio',
  '/tasks': 'Tasks',
  '/employees': 'Employees',
  '/ai/mira': 'MIRA — Memory Assistant',
  '/ai/leo': 'LEO — Analysis Assistant',
  '/settings': 'Settings',
  '/help': 'Help',
};

function titleFor(pathname) {
  if (TITLES[pathname]) return TITLES[pathname];
  if (pathname.startsWith('/projects/')) return 'Project detail';
  if (pathname.startsWith('/clients/')) return 'Client detail';
  if (pathname.startsWith('/teams/')) return 'Team detail';
  if (pathname.startsWith('/continuum/')) return 'Decision detail';
  return 'ORION';
}

function crumbsFor(pathname) {
  const parts = pathname.split('/').filter(Boolean);
  const crumbs = [{ label: 'ORION', to: '/' }];
  let acc = '';
  parts.forEach((part) => {
    acc += `/${part}`;
    crumbs.push({ label: TITLES[acc] || part.replace(/-/g, ' '), to: acc });
  });
  return crumbs;
}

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

export default function TopBar({ onToggleSidebar, onToggleMobile }) {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifCount, setNotifCount] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  // Cmd+K / Ctrl+K / "/" opens global search.
  useEffect(() => {
    function onKey(e) {
      const inField = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key === '/' && !inField && !searchOpen) {
        e.preventDefault();
        setSearchOpen(true);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [searchOpen]);

  // Close menus on outside click / navigation.
  useEffect(() => {
    function onClick(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
        setNotifOpen(false);
      }
    }
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);
  useEffect(() => {
    setMenuOpen(false);
    setNotifOpen(false);
  }, [location.pathname]);

  const crumbs = crumbsFor(location.pathname);

  function handleLogout() {
    logout();
    navigate('/login');
  }

  return (
    <header className="app-topbar">
      <button
        className="icon-btn d-lg-none"
        type="button"
        aria-label="Open navigation menu"
        onClick={onToggleMobile}
      >
        ☰
      </button>
      <button
        className="icon-btn d-none d-lg-inline-flex"
        type="button"
        aria-label="Collapse sidebar"
        title="Collapse sidebar"
        onClick={onToggleSidebar}
      >
        ◀
      </button>

      <div className="flex-grow-1 min-w-0">
        <nav className="app-topbar__crumbs" aria-label="Breadcrumb">
          {crumbs.map((c, i) => (
            <span key={c.to}>
              {i > 0 && ' / '}
              {i === crumbs.length - 1 ? c.label : <Link to={c.to}>{c.label}</Link>}
            </span>
          ))}
        </nav>
        <h1 className="app-topbar__title">{titleFor(location.pathname)}</h1>
      </div>

      <button className="topbar-search-btn" type="button" onClick={() => setSearchOpen(true)} aria-label="Search (Ctrl+K)">
        <span><span aria-hidden="true">⌕ </span><span className="topbar-search-btn__label">Search…</span></span>
        <kbd>Ctrl K</kbd>
      </button>

      <div className="topbar-menu" ref={menuRef}>
        <button
          className="icon-btn"
          type="button"
          aria-label={`Notifications${notifCount ? `, ${notifCount} items need attention` : ''}`}
          title="Notifications"
          onClick={() => {
            setNotifOpen((v) => !v);
            setMenuOpen(false);
          }}
        >
          <span aria-hidden="true">🔔</span>
          {notifCount ? <span className="icon-btn__count">{notifCount}</span> : null}
        </button>
        <NotificationsPanel open={notifOpen} onClose={() => setNotifOpen(false)} onCount={setNotifCount} />
      </div>

      <Link className="icon-btn" to="/ai/mira" title="Ask MIRA" aria-label="Ask MIRA, the memory assistant">
        <span aria-hidden="true">✦</span>
      </Link>

      <button
        className="icon-btn"
        type="button"
        aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        onClick={toggleTheme}
      >
        <span aria-hidden="true">{theme === 'dark' ? '☀' : '☾'}</span>
      </button>

      <div className="topbar-menu">
        <button
          className="orion-avatar"
          type="button"
          aria-label="Account menu"
          aria-expanded={menuOpen}
          onClick={() => {
            setMenuOpen((v) => !v);
            setNotifOpen(false);
          }}
        >
          {initials(user?.name)}
        </button>
        {menuOpen && (
          <div className="topbar-menu__panel">
            <div className="topbar-menu__head">
              <strong className="d-block text-truncate" style={{ color: 'var(--orion-text)' }}>{user?.name}</strong>
              {user?.email} · {user?.role}
            </div>
            <Link to="/settings">Settings</Link>
            <Link to="/help">Help</Link>
            <button type="button" onClick={handleLogout}>Sign out</button>
          </div>
        )}
      </div>

      <GlobalSearch open={searchOpen} onClose={() => setSearchOpen(false)} />
    </header>
  );
}
