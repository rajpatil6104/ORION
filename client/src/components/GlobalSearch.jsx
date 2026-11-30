import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../services/api';

// Global search (Cmd+K / "/"). Searches ONLY entities with a real endpoint:
// projects, tasks, employees, clients, teams (list endpoints, filtered
// client-side) and decisions (searchDecisions). Results navigate to the
// record — tasks open their project, which is where task detail lives.
export default function GlobalSearch({ open, onClose }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIdx(0);
    inputRef.current?.focus();
    if (data) return;
    setLoading(true);
    Promise.all([
      api.listProjects(),
      api.listTasks(),
      api.listEmployees(),
      api.listClients(),
      api.listTeams(),
    ])
      .then(([projects, tasks, employees, clients, teams]) => {
        setData({ projects, tasks, employees, clients, teams });
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open ]);

  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') onClose();
    }
    if (open) window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const q = query.trim().toLowerCase();
  const results = useMemo(() => {
    if (!data || q.length < 2) return [];
    const match = (text) => (text || '').toLowerCase().includes(q);
    const out = [];
    const push = (group, items) => {
      items.slice(0, 5).forEach((item) => out.push({ group, ...item }));
    };
    push('Projects', data.projects.filter((p) => match(p.name) || match(p.description)).map((p) => ({
      title: p.name, meta: `${p.status} · ${p.progress}% complete`, to: `/projects/${p._id}`,
    })));
    push('Tasks', data.tasks.filter((t) => match(t.title)).map((t) => ({
      title: t.title,
      meta: `${t.projectId?.name || 'No project'} · ${t.status} · opens its project`,
      to: t.projectId?._id ? `/projects/${t.projectId._id}` : '/tasks',
    })));
    push('Employees', data.employees.filter((e) => match(e.name) || match(e.title)).map((e) => ({
      title: e.name, meta: `${e.title || ''} · ${e.team || ''}`.trim(), to: '/employees',
    })));
    push('Clients', data.clients.filter((c) => match(c.name) || match(c.contactPerson)).map((c) => ({
      title: c.name, meta: c.contactPerson || c.status || '', to: `/clients/${c._id}`,
    })));
    push('Teams', data.teams.filter((t) => match(t.name)).map((t) => ({
      title: t.name, meta: `${(t.members || []).length} member(s)`, to: `/teams/${t._id}`,
    })));
    return out;
  }, [data, q]);

  const [decisionResults, setDecisionResults] = useState([]);
  useEffect(() => {
    if (!open || q.length < 2) {
      setDecisionResults([]);
      return;
    }
    const timer = setTimeout(() => {
      api
        .searchDecisions({ q })
        .then((rows) =>
          setDecisionResults(
            (rows || []).slice(0, 5).map((d) => ({
              group: 'Decisions',
              title: d.title,
              meta: `${d.projectId?.name || '—'} · ${d.category} · outcome: ${d.outcome}`,
              to: `/continuum/${d._id}`,
            }))
          )
        )
        .catch(() => setDecisionResults([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [open, q]);

  const all = [...results, ...decisionResults];
  useEffect(() => setActiveIdx(0), [q]);

  function go(item) {
    if (!item) return;
    onClose();
    navigate(item.to);
  }

  function onKeyDown(e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => Math.min(i + 1, all.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      go(all[activeIdx]);
    }
  }

  if (!open) return null;

  let lastGroup = null;
  return (
    <div className="search-overlay" onClick={onClose} role="dialog" aria-modal="true" aria-label="Search ORION">
      <div className="search-modal" onClick={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          className="search-modal__input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Search projects, tasks, people, clients, teams, decisions…"
          aria-label="Search projects, tasks, people, clients, teams and decisions"
        />
        <div className="search-modal__results">
          {loading && <p className="text-muted p-3 mb-0">Loading records…</p>}
          {error && <p className="alert alert-danger m-3 mb-0">{error}</p>}
          {!loading && !error && q.length < 2 && (
            <p className="text-muted p-3 mb-0">Type at least 2 characters. ↑↓ to move, Enter to open.</p>
          )}
          {!loading && !error && q.length >= 2 && all.length === 0 && (
            <p className="text-muted p-3 mb-0">No matches for “{query}”.</p>
          )}
          {all.map((item, i) => {
            const header = item.group !== lastGroup ? item.group : null;
            lastGroup = item.group;
            return (
              <div key={`${item.group}-${item.to}-${i}`}>
                {header && <div className="search-group">{header}</div>}
                <button
                  type="button"
                  className={`search-result ${i === activeIdx ? 'search-result--active' : ''}`}
                  onClick={() => go(item)}
                  onMouseEnter={() => setActiveIdx(i)}
                >
                  <span className="search-result__title">{item.title}</span>
                  <span className="search-result__meta">{item.meta}</span>
                </button>
              </div>
            );
          })}
        </div>
        <div className="search-modal__foot">
          Searches real records only — projects, tasks, employees, clients, teams and decisions.
        </div>
      </div>
    </div>
  );
}
