import { useEffect, useState } from 'react';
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

const CAUSE_COLOURS = ['#dc3545', '#fd7e14', '#0d6efd', '#6c757d', '#ffc107'];

export default function Insight() {
  const [delay, setDelay] = useState(null);
  const [performance, setPerformance] = useState(null);
  const [resources, setResources] = useState(null);
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectId] = useState('');
  const [projectInsight, setProjectInsight] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      api.insightDelayCauses(),
      api.insightPerformance(),
      api.insightResources(),
      api.listProjects(),
    ])
      .then(([d, p, r, projs]) => {
        setDelay(d);
        setPerformance(p);
        setResources(r);
        setProjects(projs);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!projectId) {
      setProjectInsight(null);
      return;
    }
    api
      .insightProject(projectId)
      .then(setProjectInsight)
      .catch((err) => setError(err.message));
  }, [projectId]);

  if (loading) return <p className="text-muted">Loading INSIGHT…</p>;
  if (error) {
    return (
      <div>
        <h1 className="h3 mb-3">INSIGHT — Analysis</h1>
        <div className="alert alert-danger">{error}</div>
        <p className="text-muted">
          INSIGHT is computed by the Python analysis service. If the message says it is not
          reachable, start it first: <code>cd ml-service &amp;&amp; uvicorn app:app --host 127.0.0.1 --port 8000</code>
        </p>
      </div>
    );
  }

  const topLoaded = (resources?.employees || []).slice(0, 10);

  return (
    <div>
      <h1 className="h3 mb-1">INSIGHT — Analysis</h1>
      <p className="text-muted mb-4">
        Why are projects delayed? Every number below is computed from the real project, task
        and decision data — change the data and the numbers move.
      </p>

      <div className="row g-4">
        <div className="col-lg-6">
          <div className="card h-100">
            <div className="card-body">
              <h2 className="h5">Why are projects delayed?</h2>
              {delay?.causes?.length ? (
                <Doughnut
                  data={{
                    labels: delay.causes.map((c) => c.label),
                    datasets: [{
                      data: delay.causes.map((c) => c.count),
                      backgroundColor: CAUSE_COLOURS,
                    }],
                  }}
                  options={{ plugins: { legend: { position: 'bottom' } } }}
                />
              ) : (
                <p className="text-muted">No delayed project with a recorded delay reason.</p>
              )}
              <p className="text-muted mt-3 mb-0">{delay?.insight}</p>
              <p className="small text-muted mb-0">
                {delay?.delayedProjects} delayed of {delay?.totalProjects} projects
                {delay?.delayedWithKnownReason !== undefined &&
                  ` · ${delay.delayedWithKnownReason} with a recorded reason`}
              </p>
            </div>
          </div>
        </div>

        <div className="col-lg-6">
          <div className="card h-100">
            <div className="card-body">
              <h2 className="h5">Performance by team</h2>
              {performance?.byTeam?.length ? (
                <Bar
                  data={{
                    labels: performance.byTeam.map((t) => t.name),
                    datasets: [
                      {
                        label: 'On time',
                        data: performance.byTeam.map((t) => t.total - t.delayed),
                        backgroundColor: '#198754',
                      },
                      {
                        label: 'Delayed',
                        data: performance.byTeam.map((t) => t.delayed),
                        backgroundColor: '#dc3545',
                      },
                    ],
                  }}
                  options={{
                    scales: { x: { stacked: true }, y: { stacked: true, ticks: { stepSize: 1 } } },
                    plugins: { legend: { position: 'bottom' } },
                  }}
                />
              ) : (
                <p className="text-muted">No project data yet.</p>
              )}
              <p className="text-muted mt-3 mb-0">{performance?.insight}</p>
              <p className="small text-muted mb-0">
                Tasks: {performance?.tasks?.done} of {performance?.tasks?.total} done
                ({performance?.tasks?.completionPct}%)
              </p>
            </div>
          </div>
        </div>

        <div className="col-lg-12">
          <div className="card">
            <div className="card-body">
              <h2 className="h5">Who is overloaded?</h2>
              {topLoaded.length ? (
                <Bar
                  data={{
                    labels: topLoaded.map((e) => `${e.name} (${e.team})`),
                    datasets: [
                      {
                        label: 'Open tasks',
                        data: topLoaded.map((e) => e.openTasks),
                        backgroundColor: '#dc3545',
                      },
                      {
                        label: 'Done tasks',
                        data: topLoaded.map((e) => e.doneTasks),
                        backgroundColor: '#198754',
                      },
                    ],
                  }}
                  options={{
                    indexAxis: 'y',
                    scales: { x: { ticks: { stepSize: 1 } } },
                    plugins: { legend: { position: 'bottom' } },
                  }}
                />
              ) : (
                <p className="text-muted">No employees in the data yet.</p>
              )}
              <p className="text-muted mt-3 mb-0">{resources?.insight}</p>
              <div className="table-responsive mt-3">
                <table className="table table-sm">
                  <thead>
                    <tr><th>Employee</th><th>Team</th><th>Open</th><th>Done</th><th>Load</th></tr>
                  </thead>
                  <tbody>
                    {(resources?.employees || []).map((e) => (
                      <tr key={e.name}>
                        <td>{e.name}</td>
                        <td>{e.team}</td>
                        <td>{e.openTasks}</td>
                        <td>{e.doneTasks}</td>
                        <td>
                          {e.overloaded
                            ? <span className="badge bg-danger">Overloaded (5+ open)</span>
                            : <span className="badge bg-success">OK</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>

        <div className="col-lg-12">
          <div className="card">
            <div className="card-body">
              <h2 className="h5">One project, analysed</h2>
              <select
                className="form-select mb-3"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
              >
                <option value="">Pick a project…</option>
                {projects.map((p) => (
                  <option key={p._id} value={p._id}>{p.name} ({p.status})</option>
                ))}
              </select>
              {projectInsight && (
                <div>
                  <p className="mb-1">
                    <strong>{projectInsight.project.name}</strong> — {projectInsight.project.status},
                    {' '}{projectInsight.project.progress}% complete, {projectInsight.delayDays} day(s) late,
                    {' '}{projectInsight.project.scopeChanges} scope change(s).
                  </p>
                  <p className="mb-1">
                    Tasks: {projectInsight.tasks.done} of {projectInsight.tasks.total} done
                    ({projectInsight.tasks.completionPct}%), {projectInsight.tasks.blocked} blocked.
                    Decisions recorded: {projectInsight.decisions.total}.
                  </p>
                  <p className="text-muted mb-0">{projectInsight.insight}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
