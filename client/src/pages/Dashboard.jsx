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
import PageHeader from '../components/PageHeader';
import LoadingState from '../components/LoadingState';
import EmptyState from '../components/EmptyState';

ChartJS.register(ArcElement, BarElement, CategoryScale, LinearScale, Title, Tooltip, Legend);

const STATUS_COLOURS = {
  planned: '#94a3b8',
  active: '#2563eb',
  delayed: '#dc2626',
  completed: '#15803d',
  cancelled: '#cbd5e1',
  todo: '#94a3b8',
  'in-progress': '#2563eb',
  done: '#15803d',
  blocked: '#dc2626',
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

  if (loading) return <LoadingState message="Loading dashboard…" />;
  if (error) return <div className="alert alert-danger">{error}</div>;
  if (!summary) return null;

  const { counts, projectsByStatus, tasksByStatus, atRiskProjects, recentDecisions, upcomingDeadlines } = summary;

  const cards = [
    { label: 'Active projects', value: counts.activeProjects, link: '/projects?status=active', accent: 'stat-card--blue' },
    { label: 'Tasks due in 7 days', value: counts.tasksDueSoon, link: '/tasks', accent: 'stat-card--amber' },
    { label: 'At-risk projects', value: counts.delayedProjects, link: '/projects?status=delayed', accent: 'stat-card--red' },
    { label: 'Decisions recorded', value: counts.decisionsRecorded, link: '/continuum', accent: 'stat-card--teal' },
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Overview"
        title="Dashboard"
        subtitle={`${counts.totalProjects} projects · ${counts.totalTasks} tasks (${counts.tasksDone} done) · ${counts.totalEmployees} employees`}
      />

      <div className="row g-3 mb-4">
        {cards.map((c) => (
          <div className="col-md-3 col-6" key={c.label}>
            <Link to={c.link} className="text-decoration-none stat-link">
              <div className={`card h-100 stat-card ${c.accent}`}>
                <div className="card-body">
                  <div className="stat-value">{c.value}</div>
                  <div className="stat-label">{c.label}</div>
                  <div className="small mt-2 fw-semibold" style={{ color: 'var(--orion-teal-dark)' }}>
                    View →
                  </div>
                </div>
              </div>
            </Link>
          </div>
        ))}
      </div>

      <div className="row g-3 mb-4">
        <div className="col-md-6">
          <div className="card h-100 chart-card">
            <div className="card-body">
              <h2 className="h5 card-title">Projects by status</h2>
              <div className="chart-wrap">
                <Doughnut
                  data={{
                    labels: projectsByStatus.map((s) => s.status),
                    datasets: [
                      {
                        data: projectsByStatus.map((s) => s.count),
                        backgroundColor: projectsByStatus.map((s) => STATUS_COLOURS[s.status] || '#94a3b8'),
                        borderWidth: 2,
                        borderColor: '#ffffff',
                      },
                    ],
                  }}
                  options={{ maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } }}
                />
              </div>
            </div>
          </div>
        </div>
        <div className="col-md-6">
          <div className="card h-100 chart-card">
            <div className="card-body">
              <h2 className="h5 card-title">Tasks by status</h2>
              <div className="chart-wrap">
                <Bar
                  data={{
                    labels: tasksByStatus.map((s) => s.status),
                    datasets: [
                      {
                        label: 'Tasks',
                        data: tasksByStatus.map((s) => s.count),
                        backgroundColor: tasksByStatus.map((s) => STATUS_COLOURS[s.status] || '#94a3b8'),
                        borderRadius: 6,
                      },
                    ],
                  }}
                  options={{ maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { ticks: { precision: 0 } } } }}
                />
              </div>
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
                <EmptyState icon="✓" title="No at-risk projects" hint="Nothing is delayed or overdue right now." />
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
                <EmptyState icon="○" title="No decisions recorded yet" hint="Record decisions in CONTINUUM to build the organisation's memory." />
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
            <EmptyState icon="○" title="Nothing due in the next 7 days" />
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
