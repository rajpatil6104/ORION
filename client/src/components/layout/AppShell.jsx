import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import Sidebar from './Sidebar';
import TopBar from './TopBar';

// Replaces the old top Navbar. Protected pages render inside this shell:
// collapsible left sidebar + top bar + content + footer. Auth pages
// (/login, /register) render outside it in App.jsx.
export default function AppShell() {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const shellClass = [
    'app-shell',
    collapsed ? 'app-shell--collapsed' : '',
    mobileOpen ? 'app-shell--mobile-open' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={shellClass}>
      <div className="sidebar-scrim" onClick={() => setMobileOpen(false)} aria-hidden="true" />
      <Sidebar onNavigate={() => setMobileOpen(false)} />
      <div className="app-body">
        <TopBar
          onToggleSidebar={() => setCollapsed((v) => !v)}
          onToggleMobile={() => setMobileOpen((v) => !v)}
        />
        <main className="app-main">
          <Outlet />
        </main>
        <footer className="app-footer">
          <div className="app-footer__inner">
            <span>
              <strong>ORION</strong> — Organizational Intelligence Platform
            </span>
            <span>Remember. Analyze. Predict. Decide.</span>
          </div>
        </footer>
      </div>
    </div>
  );
}
