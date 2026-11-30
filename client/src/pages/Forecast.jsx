import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import PageHeader from '../components/PageHeader';
import LoadingState from '../components/LoadingState';

function riskBadge(risk) {
  return risk === 'high'
    ? <span className="badge bg-danger">High risk</span>
    : risk === 'medium'
      ? <span className="badge bg-warning text-dark">Medium risk</span>
      : <span className="badge bg-success">Low risk</span>;
}

export default function Forecast() {
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectId] = useState('');
  const [prediction, setPrediction] = useState(null);
  const [history, setHistory] = useState([]);
  const [models, setModels] = useState(null);
  const [accuracy, setAccuracy] = useState(null);
  const [loading, setLoading] = useState(true);
  const [predicting, setPredicting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([api.listProjects(), api.forecastModels(), api.forecastAccuracy()])
      .then(([projs, m, a]) => {
        setProjects(projs);
        setModels(m);
        setAccuracy(a);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  async function runPrediction(id) {
    setPredicting(true);
    setError('');
    try {
      const result = await api.predictProject(id);
      setPrediction(result);
      setHistory(await api.forecastHistory(id));
      setAccuracy(await api.forecastAccuracy());
    } catch (err) {
      setError(err.message);
    } finally {
      setPredicting(false);
    }
  }

  useEffect(() => {
    if (!projectId) {
      setPrediction(null);
      setHistory([]);
      return;
    }
    api.forecastHistory(projectId).then(setHistory).catch(() => {});
  }, [projectId]);

  if (loading) return <LoadingState message="Loading FORECAST…" />;

  const selected = projects.find((p) => p._id === projectId);

  return (
    <div>
      <PageHeader
        eyebrow="Predict"
        title="FORECAST — Risk Intelligence"
        subtitle="Success probability, risk level and completion time for a project — from the rule-based baseline first, then the trained ML models. Every prediction is saved, so predicted vs actual can be compared later. Predictions are estimates, not guaranteed outcomes."
      />

      {error && <div className="alert alert-danger">{error}</div>}

      <div className="card mb-4">
        <div className="card-body">
          <div className="row g-2 align-items-end">
            <div className="col-md-8">
              <label className="form-label" htmlFor="forecast-project">Pick a project</label>
              <select
                id="forecast-project"
                className="form-select"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
              >
                <option value="">Pick a project…</option>
                {projects.map((p) => (
                  <option key={p._id} value={p._id}>{p.name} ({p.status})</option>
                ))}
              </select>
            </div>
            <div className="col-md-4">
              <button
                className="btn btn-primary w-100"
                disabled={!projectId || predicting}
                onClick={() => runPrediction(projectId)}
              >
                {predicting ? 'Predicting…' : 'Predict this project'}
              </button>
            </div>
          </div>
          <p className="small text-muted mt-3 mb-0">
            Model: {models?.trained
              ? `${models.bestModel} — seed-data pipeline check: accuracy ${models.bestAccuracy} on ${models.bestF1 !== undefined && models.bestF1 !== null ? `F1 ${models.bestF1}, PR-AUC ${models.bestPRAuc ?? '—'}, ` : ''}a small test set of seeded demo projects. Not proof of a strong model.`
              : 'rule-based baseline — no trained model yet, run `python train.py` in ml-service to train one.'}
          </p>
        </div>
      </div>

      {prediction && selected && (
        <div className="row g-4 mb-4">
          <div className="col-md-4">
            <div className="card h-100"><div className="card-body">
              <h2 className="h5">Success probability</h2>
              <p className="display-6 mb-1">{prediction.successProbability}%</p>
              {riskBadge(prediction.riskLevel)}
              <p className="small text-muted mt-2 mb-0">Model: {prediction.modelUsed}</p>
            </div></div>
          </div>
          <div className="col-md-4">
            <div className="card h-100"><div className="card-body">
              <h2 className="h5">Predicted completion</h2>
              <p className="display-6 mb-1">{prediction.predictedDays} days</p>
              <p className="mb-0">
                {prediction.predictedDelayDays > 0
                  ? `${prediction.predictedDelayDays} day(s) late vs the plan`
                  : 'On time vs the plan'}
              </p>
              <p className="small text-muted mb-0">Planned: {prediction.context?.plannedDays} days</p>
            </div></div>
          </div>
          <div className="col-md-4">
            <div className="card h-100"><div className="card-body">
              <h2 className="h5">Baseline vs ML</h2>
              <p className="mb-1">
                Baseline: {prediction.baseline?.successProbability}% success,{' '}
                {prediction.baseline?.predictedDays} days
              </p>
              <p className="mb-0">
                ML: {prediction.successProbability}% success, {prediction.predictedDays} days
              </p>
              <p className="small text-muted mt-2 mb-0">
                The baseline always works; the ML model is used when train.py has been run.
              </p>
            </div></div>
          </div>
          <div className="col-12">
            <div className="card"><div className="card-body">
              <h2 className="h5">Top factors — why this prediction</h2>
              <ul className="mb-0">
                {(prediction.topFactors || []).map((f, i) => <li key={i}>{f}</li>)}
              </ul>
            </div></div>
          </div>
        </div>
      )}

      <div className="row g-4">
        <div className="col-lg-7">
          <div className="card"><div className="card-body">
            <h2 className="h5">Risk register {selected ? `— ${selected.name}` : ''}</h2>
            <p className="small text-muted">
              Every saved prediction for the selected project, newest first — this is the risk register.
              The matrix below groups those same saved predictions by risk level only.
            </p>
            {history.length === 0 ? (
              <p className="text-muted mb-0">
                No predictions saved for this project yet. Run a prediction above — it is saved automatically.
              </p>
            ) : (
              <div className="table-responsive">
                <table className="table table-sm mb-0">
                  <thead><tr><th>Date</th><th>Success</th><th>Risk</th><th>Days</th><th>Model</th><th>Actual</th></tr></thead>
                  <tbody>
                    {history.map((h) => (
                      <tr key={h._id}>
                        <td>{new Date(h.date).toLocaleDateString()}</td>
                        <td>{h.successProbability}%</td>
                        <td>{riskBadge(h.riskLevel)}</td>
                        <td>{h.predictedDays}</td>
                        <td className="small">{h.modelUsed}</td>
                        <td>{h.actualOutcome || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="small mt-3 mb-0">
              <Link to={selected ? `/projects/${selected._id}` : '/projects'}>Open the project</Link> to see
              its tasks, decisions and predictions together.
            </p>
          </div></div>
        </div>
        <div className="col-lg-5">
          <div className="card mb-3"><div className="card-body">
            <h2 className="h5">Risk matrix — derived from predicted success probability</h2>
            <p className="small text-muted">
              Counts of the selected project's saved predictions by risk level. Risk level is derived
              from predicted success probability alone (high ≥ 60 / medium ≥ 35 risk score, see the
              risk formula) — no impact scores are invented or shown.
            </p>
            {history.length === 0 ? (
              <p className="text-muted mb-0">Pick a project with saved predictions to see its matrix.</p>
            ) : (
              <div className="risk-matrix">
                {[
                  { level: 'low', label: 'Low risk', cls: 'risk-matrix__cell--low', hint: 'Highest predicted success' },
                  { level: 'medium', label: 'Medium risk', cls: 'risk-matrix__cell--medium', hint: 'Moderate predicted success' },
                  { level: 'high', label: 'High risk', cls: 'risk-matrix__cell--high', hint: 'Lowest predicted success' },
                ].map((cell) => {
                  const count = history.filter((h) => h.riskLevel === cell.level).length;
                  return (
                    <div className={`risk-matrix__cell ${cell.cls}`} key={cell.level}>
                      <div className="risk-matrix__count">{count}</div>
                      <div className="risk-matrix__label">{cell.label}</div>
                      <div className="risk-matrix__hint">{cell.hint} · {history.length ? Math.round((count / history.length) * 100) : 0}% of saved predictions</div>
                    </div>
                  );
                })}
              </div>
            )}
          </div></div>
          <div className="card"><div className="card-body">
            <h2 className="h5">How accurate is it?</h2>
            {accuracy?.training?.bestModel ? (
              <div>
                <p className="mb-1">
                  Best model: <strong>{accuracy.training.bestModel}</strong> — accuracy{' '}
                  <strong>{accuracy.training.bestAccuracy}</strong>, F1{' '}
                  <strong>{accuracy.training.bestF1 ?? '—'}</strong>, PR-AUC{' '}
                  <strong>{accuracy.training.bestPRAuc ?? '—'}</strong> on {accuracy.training.testSize} test projects
                  (trained on {accuracy.training.trainSize}).
                  <span className="d-block small text-muted">
                    Seed-data pipeline check only — a small test set of seeded demo projects, not proof of a strong model.
                    {accuracy.training.split ? ` Split: ${accuracy.training.split}.` : ''}
                  </span>
                </p>
                <p className="mb-1 small text-muted">
                  {Object.entries(accuracy.training.models || {}).map(([name, m]) => (
                    <span key={name} className="d-block">{name}: accuracy {m.accuracy}, F1 {m.f1 ?? '—'}, PR-AUC {m.prAuc ?? '—'}</span>
                  ))}
                  Days regression MAE: {accuracy.training.daysRegressorMAE ?? '—'} day(s).
                </p>
              </div>
            ) : (
              <p className="text-muted">No trained model yet — run <code>python train.py</code> in ml-service.</p>
            )}
            <p className="mb-0">
              Live predicted vs actual: {accuracy?.live?.withActualOutcome || 0} of{' '}
              {accuracy?.live?.predictionsSaved || 0} saved predictions have an actual outcome recorded
              {accuracy?.live?.liveAccuracy !== null && accuracy?.live?.liveAccuracy !== undefined
                ? ` — ${accuracy.live.liveAccuracy}% agreed with the outcome.`
                : '.'}
            </p>
            <p className="small text-muted mt-2 mb-0">
              Scores are measured on seeded demo data — what matters is that the pipeline
              runs end to end, not an inflated accuracy number.
            </p>
          </div></div>
        </div>
      </div>
    </div>
  );
}
