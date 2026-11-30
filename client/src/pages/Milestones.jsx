import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import PageHeader from '../components/PageHeader';
import LoadingState from '../components/LoadingState';
import EmptyState from '../components/EmptyState';

const BADGE = {
  completed: 'bg-success',
  'in-progress': 'bg-primary',
  planned: 'bg-secondary',
  overdue: 'bg-danger',
};

function formatDate(value) {
  return value ? new Date(value).toLocaleDateString() : '—';
}

export default function Milestones() {
  const [milestones, setMilestones] = useState([]);
  const [projects, setProjects] = useState([]);
  const [projectFilter, setProjectFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [view, setView] = useState('table');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  function load() {
    setLoading(true);
    Promise.all([
      api.listMilestones({
        ...(projectFilter ? { projectId: projectFilter } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
      }),
      api.listProjects(),
    ])
      .then(([m, p]) => {
        setMilestones(m);
        setProjects(p);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }

  useEffect(load, [projectFilter, statusFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  // Timeline view: chronological, earliest first (the list API already
  // sorts by targetDate). Overdue items sort by their target date too —
  // the badge, not the position, marks them overdue.
  const sorted = [...milestones].sort((a, b) => new Date(a.targetDate) - new Date(b.targetDate));

  return (
    <div>
      <PageHeader
        eyebrow="NEXUS"
        title="Milestones"
        subtitle="Every milestone across all projects — table or chronological timeline. Overdue is derived from the target date, never stored."
      />
      {error && <div className="alert alert-danger">{error}</div>}

      <div className="row g-2 mb-3">
        <div className="col-md-4">
          <select className="form-select" value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}>
            <option value="">All projects</option>
            {projects.map((p) => (
              <option key={p._id} value={p._id}>{p.name}</option>
            ))}
          </select>
        </div>
        <div className="col-md-3">
          <select className="form-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All statuses</option>
            <option value="planned">Planned</option>
            <option value="in-progress">In progress</option>
            <option value="completed">Completed</option>
          </select>
        </div>
        <div className="col-md-3">
          <div className="btn-group" role="group" aria-label="Milestone view">
            <button className={`btn btn-outline-primary ${view === 'table' ? 'active' : ''}`} onClick={() => setView('table')}>
              Table
            </button>
            <button className={`btn btn-outline-primary ${view === 'timeline' ? 'active' : ''}`} onClick={() => setView('timeline')}>
              Timeline
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <LoadingState message="Loading milestones…" />
      ) : milestones.length === 0 ? (
        <EmptyState icon="◍" title="No milestones match these filters" hint="Try clearing a filter — milestones live on each project's Milestones tab." />
      ) : view === 'table' ? (
        <div className="table-responsive">
          <table className="table table-hover align-middle">
            <thead><tr><th>Milestone</th><th>Project</th><th>Target date</th><th>Status</th><th>Owner</th></tr></thead>
            <tbody>
              {milestones.map((m) => (
                <tr key={m._id}>
                  <td>
                    <Link to={`/projects/${m.projectId?._id || m.projectId}`}>{m.title}</Link>
                    {m.description && <span className="text-muted small d-block">{m.description}</span>}
                  </td>
                  <td>{m.projectId?.name || '—'}</td>
                  <td>{formatDate(m.targetDate)}</td>
                  <td><span className={`badge ${BADGE[m.effectiveStatus] || 'bg-secondary'}`}>{m.effectiveStatus}</span></td>
                  <td>{m.owner?.name || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className="list-group">
          {sorted.map((m) => (
            <li className="list-group-item" key={m._id}>
              <div className="d-flex justify-content-between flex-wrap gap-2">
                <span>
                  <strong>{formatDate(m.targetDate)}</strong> —{' '}
                  <Link to={`/projects/${m.projectId?._id || m.projectId}`}>{m.title}</Link>
                  <span className="text-muted small"> · {m.projectId?.name || '—'}</span>
                </span>
                <span className={`badge ${BADGE[m.effectiveStatus] || 'bg-secondary'}`}>{m.effectiveStatus}</span>
              </div>
              {m.description && <span className="small text-muted d-block">{m.description}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
