import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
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

// Decision detail view: the full decision, its (immutable) reason,
// outcome flow, linked tasks and similar past decisions with citations.
export default function DecisionDetail() {
  const { id } = useParams();
  const { canManage, user } = useAuth();
  const [decision, setDecision] = useState(null);
  const [outcomeForm, setOutcomeForm] = useState({ outcome: 'pending', outcomeNotes: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api.getDecision(id)
      .then((d) => {
        setDecision(d);
        setOutcomeForm({ outcome: d.outcome, outcomeNotes: d.outcomeNotes || '' });
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [id]);

  async function handleOutcomeSave(e) {
    e.preventDefault();
    setError('');
    try {
      const updated = await api.updateDecision(id, outcomeForm);
      setDecision((d) => ({ ...d, outcome: updated.outcome, outcomeNotes: updated.outcomeNotes }));
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDelete() {
    if (!window.confirm(`Delete the decision "${decision.title}" from Memory?`)) return;
    try {
      await api.deleteDecision(id);
      window.location.assign('/continuum');
    } catch (err) {
      setError(err.message);
    }
  }

  if (loading) return <LoadingState message="Loading decision…" />;
  if (error && !decision) {
    return (
      <div>
        <PageHeader eyebrow="Memory" title="Decision not found" subtitle="This decision may have been deleted." />
        <div className="alert alert-danger">{error}</div>
        <Link className="btn btn-outline-primary" to="/continuum">Back to CONTINUUM</Link>
      </div>
    );
  }
  if (!decision) return null;

  const similar = decision.similarDecisions || [];
  const linkedTasks = decision.linkedTasks || [];

  return (
    <div>
      <PageHeader
        eyebrow="Memory"
        title={decision.title}
        subtitle={`${decision.projectId?.name || '—'} · ${decision.category} · ${formatDate(decision.date)}`}
        actions={<Link className="btn btn-outline-primary" to="/continuum">Back to CONTINUUM</Link>}
      />
      {error && <div className="alert alert-danger">{error}</div>}

      <div className="row">
        <div className="col-lg-7">
          <div className="card card-body mb-3">
            <div className="d-flex justify-content-between gap-2">
              <h2 className="h5 mb-1">The decision</h2>
              <span className={`badge ${outcomeBadge(decision.outcome)} align-self-start`}>{decision.outcome}</span>
            </div>
            {decision.description && <p>{decision.description}</p>}
            <dl className="mb-0">
              <dt>Reason (immutable)</dt>
              <dd>{decision.reason}</dd>
              <dt>Decided by</dt>
              <dd>{decision.decidedBy?.name || '—'}</dd>
              <dt>Approved by</dt>
              <dd>{decision.approvedBy?.name || 'No approver recorded'}</dd>
              <dt>Alternatives considered</dt>
              <dd>
                {decision.alternativesConsidered?.length
                  ? decision.alternativesConsidered.join(', ')
                  : 'None recorded'}
              </dd>
              <dt>Outcome notes</dt>
              <dd>{decision.outcomeNotes || 'No outcome notes yet.'}</dd>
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
            <h3 className="h6">Linked tasks ({linkedTasks.length})</h3>
            {linkedTasks.length === 0 ? (
              <p className="text-muted mb-0">No tasks are linked to this decision yet.</p>
            ) : (
              <ul className="list-group">
                {linkedTasks.map((t) => (
                  <li key={t._id} className="list-group-item d-flex justify-content-between">
                    <span>{t.title}</span>
                    <span className="badge bg-secondary">{t.status}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="col-lg-5">
          <div className="card card-body">
            <h3 className="h6">Similar past cases</h3>
            <p className="small text-muted">
              Past decisions from other projects matched by category, delay reason and shared keywords.
            </p>
            {similar.length === 0 ? (
              <p className="text-muted mb-0">No similar past cases found for this project yet.</p>
            ) : (
              <ul className="list-group">
                {similar.map(({ decision: d, score, why, citation }) => (
                  <li className="list-group-item" key={d._id}>
                    <div className="d-flex justify-content-between gap-2">
                      <Link to={`/continuum/${citation?.id || d._id}`}><strong>{d.title}</strong></Link>
                      <span className="badge bg-info text-dark">score {score}</span>
                    </div>
                    <span className="d-block small text-muted">
                      {d.projectId?.name || citation?.projectName || '—'} · {d.category} · outcome: {d.outcome}
                    </span>
                    <span className="d-block small">Reason: {d.reason}</span>
                    <span className="d-block small text-muted">Why it matched: {why.join('; ')}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
