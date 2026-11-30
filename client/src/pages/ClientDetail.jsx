import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api from '../services/api';
import PageHeader from '../components/PageHeader';
import LoadingState from '../components/LoadingState';

const STATUS_BADGE = {
  planned: 'bg-secondary',
  active: 'bg-primary',
  delayed: 'bg-danger',
  completed: 'bg-success',
  cancelled: 'bg-dark',
};

function formatDate(value) {
  return value ? new Date(value).toLocaleDateString() : '—';
}

export default function ClientDetail() {
  const { id } = useParams();
  const [client, setClient] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api
      .getClient(id)
      .then(setClient)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) return <LoadingState message="Loading client…" />;
  if (error) return <div className="alert alert-danger">{error}</div>;
  if (!client) return null;

  const donePct = client.totalTasks
    ? Math.round((client.doneTasks / client.totalTasks) * 100)
    : 0;

  return (
    <div>
      <Link to="/clients" className="small fw-semibold">← All clients</Link>
      <PageHeader
        eyebrow="NEXUS · Client"
        title={client.name}
        subtitle={
          <>
            {client.industry || 'No industry recorded.'}
            <span className="d-block small mt-1">
              {client.address || 'No address recorded.'}
              {client.contactName ? ` · Contact: ${client.contactName}` : ''}
              {client.contactEmail ? ` (${client.contactEmail})` : ''}
              {client.contactPhone ? ` · ${client.contactPhone}` : ''}
            </span>
          </>
        }
      />

      <div className="row g-3 mb-4">
        {[
          { label: 'Projects', value: client.projectCount ?? 0 },
          { label: 'Active projects', value: client.activeProjects ?? 0 },
          { label: 'Total tasks', value: client.totalTasks ?? 0 },
          { label: 'Tasks done', value: `${client.doneTasks ?? 0} (${donePct}%)` },
        ].map((stat) => (
          <div className="col-md-3 col-6" key={stat.label}>
            <div className="card stat-card stat-card--teal h-100">
              <div className="card-body">
                <div className="stat-value">{stat.value}</div>
                <div className="stat-label">{stat.label}</div>
              </div>
            </div>
          </div>
        ))}
      </div>

      {(client.slaNotes || client.notes) && (
        <div className="card mb-4">
          <div className="card-body">
            {client.slaNotes && (
              <p className="mb-1"><strong>SLA:</strong> {client.slaNotes}</p>
            )}
            {client.notes && <p className="mb-0 text-muted">{client.notes}</p>}
          </div>
        </div>
      )}

      <h2 className="h5 mb-3">Projects ({client.projects?.length || 0})</h2>
      {!client.projects || client.projects.length === 0 ? (
        <p className="text-muted">No projects linked to this client yet.</p>
      ) : (
        <div className="table-responsive">
          <table className="table table-hover align-middle">
            <thead><tr><th>Project</th><th>Status</th><th>Progress</th><th>Tasks done</th><th>Dates</th></tr></thead>
            <tbody>
              {client.projects.map((p) => (
                <tr key={p._id}>
                  <td><Link to={`/projects/${p._id}`}>{p.name}</Link></td>
                  <td><span className={`badge ${STATUS_BADGE[p.status] || 'bg-secondary'}`}>{p.status}</span></td>
                  <td style={{ minWidth: 140 }}>
                    <div className="progress" role="progressbar" aria-valuenow={p.progress} aria-valuemin="0" aria-valuemax="100">
                      <div className="progress-bar" style={{ width: `${p.progress}%` }} />
                    </div>
                    <span className="small text-muted">{p.progress}%</span>
                  </td>
                  <td>{p.doneTasks} / {p.totalTasks}</td>
                  <td className="small">{formatDate(p.startDate)} → {formatDate(p.plannedEndDate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
