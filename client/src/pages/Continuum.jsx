import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import DecisionForm, { DECISION_CATEGORIES } from '../components/DecisionForm';
import PageHeader from '../components/PageHeader';
import LoadingState from '../components/LoadingState';

const OUTCOMES = ['pending', 'worked', 'partly', 'failed'];

function formatDate(value) {
  return value ? new Date(value).toLocaleDateString() : '—';
}

function outcomeBadge(outcome) {
  const map = { worked: 'bg-success', partly: 'bg-warning text-dark', failed: 'bg-danger', pending: 'bg-secondary' };
  return map[outcome] || 'bg-secondary';
}

export default function Continuum() {
  const { canManage, user } = useAuth();
  const [projects, setProjects] = useState([]);
  const [users, setUsers] = useState([]);
  const [decisions, setDecisions] = useState([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [filters, setFilters] = useState({ q: '', projectId: '', category: '', outcome: '' });
  const [selected, setSelected] = useState(null);
  const [similar, setSimilar] = useState([]);
  const [similarLoading, setSimilarLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [outcomeForm, setOutcomeForm] = useState({ outcome: 'pending', outcomeNotes: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  function loadDecisions() {
    const params = {};
    if (filters.q) params.q = filters.q;
    if (filters.projectId) params.projectId = filters.projectId;
    if (filters.category) params.category = filters.category;
    if (filters.outcome) params.outcome = filters.outcome;
    return api.searchDecisions(params).then(setDecisions);
  }

  useEffect(() => {
    setLoading(true);
    Promise.all([api.listProjects(), api.listUsers(), api.listDecisions({ outcome: 'pending' })])
      .then(([projs, usrs, pending]) => {
        setProjects(projs);
        setUsers(usrs);
        setPendingCount(pending.length);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  // Keyword search is debounced (250ms, PDF 03 §6.6) so typing does not
  // fire a request per keystroke.
  useEffect(() => {
    const timer = setTimeout(() => {
      loadDecisions().catch((err) => setError(err.message));
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  async function selectDecision(d) {
    setSelected(d);
    setOutcomeForm({ outcome: d.outcome, outcomeNotes: d.outcomeNotes || '' });
    setSimilar([]);
    if (!d.projectId?._id) return;
    setSimilarLoading(true);
    try {
      const results = await api.similarDecisions(d.projectId._id);
      setSimilar(results.filter((r) => r.decision._id !== d._id));
    } catch (err) {
      setError(err.message);
    } finally {
      setSimilarLoading(false);
    }
  }

  async function handleOutcomeSave(e) {
    e.preventDefault();
    if (!selected) return;
    setError('');
    try {
      const updated = await api.updateDecision(selected._id, outcomeForm);
      setSelected(updated);
      setDecisions((list) => list.map((d) => (d._id === updated._id ? updated : d)));
      const pending = await api.listDecisions({ outcome: 'pending' });
      setPendingCount(pending.length);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDelete() {
    if (!selected) return;
    if (!window.confirm(`Delete the decision "${selected.title}" from Memory?`)) return;
    try {
      await api.deleteDecision(selected._id);
      setSelected(null);
      setDecisions((list) => list.filter((d) => d._id !== selected._id));
    } catch (err) {
      setError(err.message);
    }
  }

  if (loading) return <LoadingState message="Loading CONTINUUM…" />;

  return (
    <div>
      <PageHeader
        eyebrow="Memory"
        title="CONTINUUM — Institutional Memory"
        subtitle={
          <>
            Every decision, its reason, who approved it, and whether it worked. The organisation's
            memory — searchable, citable, and honest about what worked and what did not.
            {pendingCount > 0 && (
              <>
                {' '}
                <button
                  className="btn btn-link p-0 align-baseline"
                  onClick={() => setFilters({ q: '', projectId: '', category: '', outcome: 'pending' })}
                >
                  {pendingCount} decision{pendingCount === 1 ? '' : 's'} still waiting for an outcome.
                </button>
              </>
            )}
          </>
        }
        actions={canManage ? (
          <span className="d-flex gap-2">
            <Link className="btn btn-outline-primary" to="/continuum/search">Search</Link>
            <button className="btn btn-primary" onClick={() => setShowForm((v) => !v)}>
              {showForm ? 'Close form' : '+ Record a decision'}
            </button>
          </span>
        ) : (
          <Link className="btn btn-outline-primary" to="/continuum/search">Search</Link>
        )}
      />

      {error && <div className="alert alert-danger">{error}</div>}
      {showForm && (
        <DecisionForm
          projects={projects}
          users={users}
          onCreated={() => {
            setShowForm(false);
            loadDecisions().catch((err) => setError(err.message));
          }}
        />
      )}

      <div className="card card-body mb-3">
        <div className="row g-2">
          <div className="col-md-4">
            <input
              className="form-control"
              placeholder="Search decisions — keyword in title, reason or description…"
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
          <div className="col-md-2">
            <select className="form-select" value={filters.category}
              onChange={(e) => setFilters({ ...filters, category: e.target.value })}>
              <option value="">All categories</option>
              {DECISION_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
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
        </div>
      </div>

      <div className="row">
        <div className="col-lg-6">
          <h2 className="h5">Decision timeline ({decisions.length})</h2>
          {decisions.length === 0 ? (
            <p className="text-muted">No decisions match these filters yet.</p>
          ) : (
            <ul className="list-group">
              {decisions.map((d) => (
                <li
                  key={d._id}
                  className={`list-group-item list-group-item-action ${selected?._id === d._id ? 'active' : ''}`}
                  onClick={() => selectDecision(d)}
                  style={{ cursor: 'pointer' }}
                >
                  <div className="d-flex justify-content-between gap-2">
                    <Link to={`/continuum/${d._id}`} onClick={(e) => e.stopPropagation()}>
                      <strong>{d.title}</strong>
                    </Link>
                    <span className={`badge ${outcomeBadge(d.outcome)}`}>{d.outcome}</span>
                  </div>
                  <span className="d-block small text-muted">
                    {d.projectId?.name || '—'} · {d.category} · {formatDate(d.date)}
                  </span>
                  <span className="d-block small">Reason: {d.reason}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="col-lg-6">
          {!selected ? (
            <p className="text-muted mt-4">Select a decision to see its full history and similar past cases.</p>
          ) : (
            <div>
              <div className="card card-body mb-3">
                <div className="d-flex justify-content-between gap-2">
                  <h2 className="h5 mb-1">{selected.title}</h2>
                  <span className={`badge ${outcomeBadge(selected.outcome)} align-self-start`}>{selected.outcome}</span>
                </div>
                <p className="text-muted small mb-2">
                  {selected.projectId?.name || '—'} · {selected.category} · {formatDate(selected.date)}
                </p>
                {selected.description && <p>{selected.description}</p>}
                <dl className="mb-0">
                  <dt>Reason</dt>
                  <dd>{selected.reason}</dd>
                  <dt>Decided by</dt>
                  <dd>{selected.decidedBy?.name || '—'}</dd>
                  <dt>Approved by</dt>
                  <dd>{selected.approvedBy?.name || 'No approver recorded'}</dd>
                  <dt>Alternatives considered</dt>
                  <dd>
                    {selected.alternativesConsidered?.length
                      ? selected.alternativesConsidered.join(', ')
                      : 'None recorded'}
                  </dd>
                  <dt>Outcome notes</dt>
                  <dd>{selected.outcomeNotes || 'No outcome notes yet.'}</dd>
                </dl>
                {user?.role === 'admin' && (
                  <button className="btn btn-sm btn-outline-danger mt-3" onClick={handleDelete}>
                    Delete this decision
                  </button>
                )}
              </div>

              {canManage && (
                <form className="card card-body mb-3" onSubmit={handleOutcomeSave}>
                  <h3 className="h6">Did it work? — record the outcome</h3>
                  <p className="small text-muted">
                    The original reason above cannot be changed — only the outcome is updated,
                    so the memory stays honest.
                  </p>
                  <div className="row g-2">
                    <div className="col-md-4">
                      <select className="form-select" value={outcomeForm.outcome}
                        onChange={(e) => setOutcomeForm({ ...outcomeForm, outcome: e.target.value })}>
                        {OUTCOMES.map((o) => (
                          <option key={o} value={o}>{o}</option>
                        ))}
                      </select>
                    </div>
                    <div className="col-md-8">
                      <input className="form-control" placeholder="Outcome notes — what actually happened?"
                        value={outcomeForm.outcomeNotes}
                        onChange={(e) => setOutcomeForm({ ...outcomeForm, outcomeNotes: e.target.value })} />
                    </div>
                  </div>
                  <button className="btn btn-primary btn-sm mt-2" type="submit">Save outcome</button>
                </form>
              )}

              <div className="card card-body">
                <h3 className="h6">Similar past cases</h3>
                <p className="small text-muted">
                  Past decisions from other projects matched by category, delay reason and shared keywords.
                </p>
                {similarLoading ? (
                  <p className="text-muted">Finding similar cases…</p>
                ) : similar.length === 0 ? (
                  <p className="text-muted">No similar past cases found for this project yet.</p>
                ) : (
                  <ul className="list-group">
                    {similar.map(({ decision: d, score, why }) => (
                      <li className="list-group-item" key={d._id}>
                        <div className="d-flex justify-content-between gap-2">
                          <strong>{d.title}</strong>
                          <span className="badge bg-info text-dark">score {score}</span>
                        </div>
                        <span className="d-block small text-muted">
                          {d.projectId?.name || '—'} · {d.category} · outcome: {d.outcome}
                        </span>
                        <span className="d-block small">Reason: {d.reason}</span>
                        <span className="d-block small text-muted">Why it matched: {why.join('; ')}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
