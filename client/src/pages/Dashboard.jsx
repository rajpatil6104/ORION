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

// Dark-first palette (DEC-01) — chart colours match the design tokens.
const STATUS_COLOURS = {
  planned: '#68778d',
  active: '#49a6ff',
  delayed: '#f16b75',
  completed: '#2ccb89',
  cancelled: '#9aa8bd',
  todo: '#68778d',
  'in-progress': '#6c7cff',
  done: '#2ccb89',
  blocked: '#f16b75',
};

function formatDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString();
}

export default function Dashboard() {
  const [summary, setSummary] = useState(null);
  const [accuracy, setAccuracy] = useState(null);
  const [delayInsight, setDelayInsight] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      api.dashboardSummary(),
      api.forecastAccuracy().catch(() => null),
      api.insightDelayCauses().catch(() => null),
    ])
      .then(([s, a, d]) => {
        setSummary(s);
        setAccuracy(a);
        setDelayInsight(d);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingState message="Loading dashboard…" />;
  if (error) return <div className="alert alert-danger">{error}</div>;
  if (!summary) return null;

  const { counts, projectsByStatus, tasksByStatus, atRiskProjects, recentDecisions, upcomingDeadlines } = summary;

  // Every KPI below is computed from real API data. No trends or
  // comparisons are shown — they cannot be computed from the data.
  const openTasks = counts.totalTasks - counts.tasksDone;
  const completionPct = counts.totalProjects > 0
    ? Math.round((counts.completedProjects / counts.totalProjects) * 100)
    : 0;

  const cards = [
    { label: 'Active projects', value: counts.activeProjects, link: '/projects?status=active', accent: 'stat-card--blue' },
    { label: 'Active employees', value: counts.totalEmployees, link: '/employees', accent: 'stat-card--teal' },
    { label: 'Open tasks', value: openTasks, link: '/tasks', accent: 'stat-card--violet' },
    { label: 'Project completion', value: `${completionPct}%`, link: '/projects', accent: 'stat-card--green', sub: `${counts.completedProjects} of ${counts.totalProjects} projects completed` },
    { label: 'Identified risks', value: counts.delayedProjects, link: '/projects?status=delayed', accent: 'stat-card--red', sub: 'Delayed projects — the at-risk set' },
    { label: 'Knowledge records', value: counts.decisionsRecorded, link: '/continuum', accent: 'stat-card--amber', sub: 'Decisions recorded in CONTINUUM' },
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Overview"
        title="Organizational Intelligence Overview"
        subtitle="Understand your organization's operations, knowledge, performance and emerging project risks."
      />

      <div className="row g-3 mb-4">
        {cards.map((c) => (
          <div className="col-md-4 col-6" key={c.label}>
            <Link to={c.link} className="text-decoration-none stat-link">
              <div className={`card h-100 stat-card ${c.accent}`}>
                <div className="card-body">
                  <div className="stat-value">{c.value}</div>
                  <div className="stat-label">{c.label}</div>
                  {c.sub && <div className="small mt-1" style={{ color: 'var(--orion-secondary)' }}>{c.sub}</div>}
                  <div className="small mt-2 fw-semibold stat-cta">View →</div>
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
              <span className="module-tag" style={{ '--module-colour': '#49a6ff' }}>NEXUS · Project Health</span>
              <h2 className="h5 card-title mt-2">Project Health Overview</h2>
              <div className="chart-wrap">
                <Doughnut
                  data={{
                    labels: projectsByStatus.map((s) => s.status),
                    datasets: [
                      {
                        data: projectsByStatus.map((s) => s.count),
                        backgroundColor: projectsByStatus.map((s) => STATUS_COLOURS[s.status] || '#68778d'),
                        borderWidth: 2,
                        borderColor: '#141c2b',
                      },
                    ],
                  }}
                  options={{ maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { color: '#9aa8bd' } } } }}
                />
              </div>
              <p className="small text-muted mb-0 mt-2">
                {counts.totalProjects} projects · {counts.activeProjects} active · {counts.delayedProjects} delayed · {counts.completedProjects} completed
              </p>
            </div>
          </div>
        </div>
        <div className="col-md-6">
          <div className="card h-100 chart-card">
            <div className="card-body">
              <span className="module-tag" style={{ '--module-colour': '#6c7cff' }}>NEXUS · Task Distribution</span>
              <h2 className="h5 card-title mt-2">Task Distribution</h2>
              <div className="chart-wrap">
                <Bar
                  data={{
                    labels: tasksByStatus.map((s) => s.status),
                    datasets: [
                      {
                        label: 'Tasks',
                        data: tasksByStatus.map((s) => s.count),
                        backgroundColor: tasksByStatus.map((s) => STATUS_COLOURS[s.status] || '#68778d'),
                        borderRadius: 6,
                      },
                    ],
                  }}
                  options={{
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                      y: { ticks: { precision: 0, color: '#9aa8bd' }, grid: { color: '#263247' } },
                      x: { ticks: { color: '#9aa8bd' }, grid: { display: false } },
                    },
                  }}
                />
              </div>
              <p className="small text-muted mb-0 mt-2">
                {counts.totalTasks} tasks · {counts.tasksDone} done · {counts.tasksDueSoon} due in the next 7 days
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="row g-3 mb-4">
        <div className="col-md-6">
          <div className="card h-100">
            <div className="card-body">
              <span className="module-tag" style={{ '--module-colour': '#f16b75' }}>FORECAST · Risk Overview</span>
              <h2 className="h5 card-title mt-2">Risk Overview</h2>
              <p className="small text-muted">
                Predictions are estimates, not guaranteed outcomes. {accuracy?.live
                  ? `${accuracy.live.predictionsSaved || 0} prediction(s) saved, ${accuracy.live.withActualOutcome || 0} with an actual outcome recorded.`
                  : 'Prediction history was not available.'}
              </p>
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
              <p className="small mt-3 mb-0">
                <Link to="/forecast">Open FORECAST — Risk Intelligence →</Link>
              </p>
            </div>
          </div>
        </div>
        <div className="col-md-6">
          <div className="card h-100">
            <div className="card-body">
              <span className="module-tag" style={{ '--module-colour': '#35c8b1' }}>CONTINUUM · Intelligence Highlights</span>
              <h2 className="h5 card-title mt-2">Intelligence Highlights</h2>
              {delayInsight?.insight ? (
                <p className="insight-note">
                  <span className="insight-note__tag">Generated insight — INSIGHT</span>
                  {delayInsight.insight}
                </p>
              ) : (
                <p className="text-muted">No generated insight available right now.</p>
              )}
              {accuracy?.training?.bestModel && (
                <p className="insight-note">
                  <span className="insight-note__tag">Generated insight — FORECAST</span>
                  Best model {accuracy.training.bestModel}: accuracy {accuracy.training.bestAccuracy}, F1{' '}
                  {accuracy.training.bestF1 ?? '—'} on {accuracy.training.testSize} seeded test projects.
                  Seed-data pipeline check only — not proof of a strong model.
                </p>
              )}
              <p className="small text-muted mb-0">
                Generated insights are computed from live data by INSIGHT and FORECAST. Static text on this
                page is labelled as such and never presented as analysis.
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="row g-3">
        <div className="col-md-6">
          <div className="card h-100">
            <div className="card-body">
              <span className="module-tag" style={{ '--module-colour': '#f4b942' }}>Organizational Activity</span>
              <h2 className="h5 card-title mt-2">Recent decisions</h2>
              {recentDecisions.length === 0 ? (
                <EmptyState icon="○" title="No decisions recorded yet" hint="Record decisions in CONTINUUM to build the organisation's memory." />
              ) : (
                <ul className="list-group list-group-flush">
                  {recentDecisions.map((d) => (
                    <li className="list-group-item" key={d._id}>
                      <Link to={`/continuum/${d._id}`}><strong>{d.title}</strong></Link>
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
        <div className="col-md-6">
          <div className="card h-100">
            <div className="card-body">
              <span className="module-tag" style={{ '--module-colour': '#f4b942' }}>Organizational Activity</span>
              <h2 className="h5 card-title mt-2">Upcoming deadlines (next 7 days)</h2>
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
      </div>
    </div>
  );
}
