import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { DECISION_CATEGORIES } from '../components/DecisionForm';
import PageHeader from '../components/PageHeader';
import LoadingState from '../components/LoadingState';

const OUTCOMES = ['pending', 'worked', 'partly', 'failed'];

// Dedicated CONTINUUM search page (PDF 03 §6.6): relevance-ranked
// results from the MongoDB text index, with filters for category,
// date range, author and project. The query is debounced 250ms so
// typing does not fire a request per keystroke.
export default function ContinuumSearch() {
  const { user } = useAuth();
  const [projects, setProjects] = useState([]);
  const [users, setUsers] = useState([]);
  const [filters, setFilters] = useState({
    q: '', projectId: '', category: '', outcome: '', author: '', dateFrom: '', dateTo: '',
  });
  const [results, setResults] = useState([]);
  const [meta, setMeta] = useState({ count: 0, searchMode: 'none' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    Promise.all([api.listProjects(), api.listUsers()])
      .then(([projs, usrs]) => { setProjects(projs); setUsers(usrs); })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    setSearching(true);
    const timer = setTimeout(() => {
      const params = {};
      if (filters.q) params.q = filters.q;
      if (filters.projectId) params.projectId = filters.projectId;
      if (filters.category) params.category = filters.category;
      if (filters.outcome) params.outcome = filters.outcome;
      if (filters.author) params.author = filters.author;
      if (filters.dateFrom) params.dateFrom = filters.dateFrom;
      if (filters.dateTo) params.dateTo = filters.dateTo;
      api.searchDecisionsWithMeta(params)
        .then(({ results: rows, meta: m }) => { setResults(rows); setMeta(m); })
        .catch((err) => setError(err.message))
        .finally(() => setSearching(false));
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  if (loading) return <LoadingState message="Loading search…" />;

  return (
    <div>
      <PageHeader
        eyebrow="Memory"
        title="Search CONTINUUM"
        subtitle="Relevance-ranked search over every decision's title, description and reason — backed by the MongoDB text index, not keyword matching."
        actions={<Link className="btn btn-outline-primary" to="/continuum">Back to timeline</Link>}
      />
      {error && <div className="alert alert-danger">{error}</div>}

      <div className="card card-body mb-3">
        <div className="row g-2">
          <div className="col-md-6">
            <input
              className="form-control"
              placeholder="Search decisions…"
              value={filters.q}
              onChange={(e) => setFilters({ ...filters, q: e.target.value })}
            />
          </div>
          <div className="col-md-3">
            <select className="form-select" value={filters.projectId}
              onChange={(e) => setFilters({ ...filters, projectId: e.target.value })}>
              <option value="">All projects</option>
              {projects.map((p) => (
                <option key={p._id} value={p._id}>{p.name}</option>
              ))}
            </select>
          </div>
          <div className="col-md-3">
            <select className="form-select" value={filters.category}
              onChange={(e) => setFilters({ ...filters, category: e.target.value })}>
              <option value="">All categories</option>
              {DECISION_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div className="col-md-3">
            <select className="form-select" value={filters.author}
              onChange={(e) => setFilters({ ...filters, author: e.target.value })}>
              <option value="">Any author</option>
              {users.map((u) => (
                <option key={u._id} value={u._id}>{u.name}</option>
              ))}
            </select>
          </div>
          <div className="col-md-3">
            <select className="form-select" value={filters.outcome}
              onChange={(e) => setFilters({ ...filters, outcome: e.target.value })}>
              <option value="">Any outcome</option>
              {OUTCOMES.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </select>
          </div>
          <div className="col-md-3">
            <label className="form-label small mb-0" htmlFor="search-from">From</label>
            <input id="search-from" type="date" className="form-control" value={filters.dateFrom}
              onChange={(e) => setFilters({ ...filters, dateFrom: e.target.value })} />
          </div>
          <div className="col-md-3">
            <label className="form-label small mb-0" htmlFor="search-to">To</label>
            <input id="search-to" type="date" className="form-control" value={filters.dateTo}
              onChange={(e) => setFilters({ ...filters, dateTo: e.target.value })} />
          </div>
        </div>
        <div className="mt-2">
          <button
            className="btn btn-sm btn-outline-secondary"
            onClick={() => setFilters({ q: '', projectId: '', category: '', outcome: '', author: '', dateFrom: '', dateTo: '' })}
          >
            Clear filters
          </button>
          {user && (
            <button
              className="btn btn-sm btn-link"
              onClick={() => setFilters((f) => ({ ...f, author: user._id || user.id }))}
            >
              Only my decisions
            </button>
          )}
        </div>
      </div>

      <p className="text-muted small">
        {searching ? 'Searching…' : `${meta.count} result${meta.count === 1 ? '' : 's'}`}
        {meta.searchMode === 'text' && ' · ranked by relevance (MongoDB text search)'}
        {meta.searchMode === 'regex-fallback' && ' · text index unavailable — showing keyword matches instead'}
        {meta.searchMode === 'none' && ' · no query — showing all decisions, newest first'}
      </p>

      {results.length === 0 ? (
        <p className="text-muted">No decisions match. Try a different word, or clear a filter.</p>
      ) : (
        <ul className="list-group">
          {results.map((d) => (
            <li key={d._id} className="list-group-item">
              <div className="d-flex justify-content-between gap-2">
                <Link to={`/continuum/${d._id}`}><strong>{d.title}</strong></Link>
                {d.textScore != null && (
                  <span className="badge bg-info text-dark">relevance {d.textScore}</span>
                )}
              </div>
              <span className="d-block small text-muted">
                {d.projectId?.name || '—'} · {d.category} · {d.date ? new Date(d.date).toLocaleDateString() : '—'} · decided by {d.decidedBy?.name || '—'}
              </span>
              <span className="d-block small">Reason: {d.reason}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
