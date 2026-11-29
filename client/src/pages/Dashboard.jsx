import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, Doughnut } from 'react-chartjs-2';
import {
  ArcElement,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  Title,
  Tooltip,
} from 'chart.js';
import api from '../services/api';

ChartJS.register(ArcElement, BarElement, CategoryScale, LinearScale, Title, Tooltip, Legend);

const STATUS_COLOURS = {
  planned: '#6c757d',
  active: '#0d6efd',
  delayed: '#dc3545',
  completed: '#198754',
  cancelled: '#adb5bd',
  todo: '#6c757d',
  'in-progress': '#0d6efd',
  done: '#198754',
  blocked: '#dc3545',
};

function formatDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString();
}

export default function Dashboard() {
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .dashboardSummary()
      .then(setSummary)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <p className="text-muted">Loading dashboard…</p>;
  if (error) return <div className="alert alert-danger">{error}</div>;
  if (!summary) return null;

  const { counts, projectsByStatus, tasksByStatus, atRiskProjects, recentDecisions, upcomingDeadlines } = summary;

  const cards = [
    { label: 'Active projects', value: counts.activeProjects, link: '/projects?status=active' },
    { label: 'Tasks due in 7 days', value: counts.tasksDueSoon, link: '/tasks' },
    { label: 'At-risk projects', value: counts.delayedProjects, link: '/projects?status=delayed' },
    { label: 'Decisions recorded', value: counts.decisionsRecorded, link: '/projects' },
  ];

  return (
    <div>
      <h1 className="h3 mb-3">Dashboard</h1>

      <div className="row g-3 mb-4">
        {cards.map((c) => (
          <div className="col-md-3 col-6" key={c.label}>
            <Link to={c.link} className="text-decoration-none">
              <div className="card h-100">
                <div className="card-body">
                  <div className="display-6">{c.value}</div>
                  <div className="text-muted">{c.label}</div>
                </div>
              </div>
            </Link>
          </div>
        ))}
      </div>
      <p className="text-muted small">
        {counts.totalProjects} projects · {counts.totalTasks} tasks ({counts.tasksDone} done) ·{' '}
        {counts.totalEmployees} employees
      </p>

      <div className="row g-3 mb-4">
        <div className="col-md-6">
          <div className="card h-100">
            <div className="card-body">
              <h2 className="h5 card-title">Projects by status</h2>
              <Doughnut
                data={{
                  labels: projectsByStatus.map((s) => s.status),
                  datasets: [
                    {
                      data: projectsByStatus.map((s) => s.count),
                      backgroundColor: projectsByStatus.map((s) => STATUS_COLOURS[s.status] || '#6c757d'),
                    },
                  ],
                }}
                options={{ plugins: { legend: { position: 'bottom' } } }}
              />
            </div>
          </div>
        </div>
        <div className="col-md-6">
          <div className="card h-100">
            <div className="card-body">
              <h2 className="h5 card-title">Tasks by status</h2>
              <Bar
                data={{
                  labels: tasksByStatus.map((s) => s.status),
                  datasets: [
                    {
                      label: 'Tasks',
                      data: tasksByStatus.map((s) => s.count),
                      backgroundColor: tasksByStatus.map((s) => STATUS_COLOURS[s.status] || '#6c757d'),
                    },
                  ],
                }}
                options={{ plugins: { legend: { display: false } }, scales: { y: { ticks: { precision: 0 } } } }}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="row g-3">
        <div className="col-md-6">
          <div className="card h-100">
            <div className="card-body">
              <h2 className="h5 card-title">At-risk projects</h2>
              {atRiskProjects.length === 0 ? (
                <p className="text-muted mb-0">No at-risk projects right now.</p>
              ) : (
                <ul className="list-group list-group-flush">
                  {atRiskProjects.map((p) => (
                    <li className="list-group-item d-flex justify-content-between align-items-center" key={p._id}>
                      <Link to={`/projects/${p._id}`}>{p.name}</Link>
                      <span>
                        <span className="badge bg-danger me-2">{p.status}</span>
                        <span className="text-muted small">{p.progress}% · due {formatDate(p.plannedEndDate)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
        <div className="col-md-6">
          <div className="card h-100">
            <div className="card-body">
              <h2 className="h5 card-title">Recent decisions</h2>
              {recentDecisions.length === 0 ? (
                <p className="text-muted mb-0">No decisions recorded yet.</p>
              ) : (
                <ul className="list-group list-group-flush">
                  {recentDecisions.map((d) => (
                    <li className="list-group-item" key={d._id}>
                      <strong>{d.title}</strong>
                      <span className="text-muted small d-block">
                        {d.projectId?.name || '—'} · {d.category} · {formatDate(d.date)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="card mt-3">
        <div className="card-body">
          <h2 className="h5 card-title">Upcoming deadlines (next 7 days)</h2>
          {upcomingDeadlines.length === 0 ? (
            <p className="text-muted mb-0">Nothing due in the next 7 days.</p>
          ) : (
            <div className="table-responsive">
              <table className="table table-sm mb-0">
                <thead>
                  <tr><th>Task</th><th>Project</th><th>Assigned to</th><th>Due</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {upcomingDeadlines.map((t) => (
                    <tr key={t._id}>
                      <td>{t.title}</td>
                      <td>{t.projectId?.name || '—'}</td>
                      <td>{t.assignedTo?.name || 'Unassigned'}</td>
                      <td>{formatDate(t.dueDate)}</td>
                      <td><span className="badge bg-secondary">{t.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
