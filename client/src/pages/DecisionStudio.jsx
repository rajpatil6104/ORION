import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import PageHeader from '../components/PageHeader';
import LoadingState from '../components/LoadingState';

export default function DecisionStudio() {
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectId] = useState('');
  const [question, setQuestion] = useState('How can I reduce delay on this project?');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [asking, setAsking] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [simulation, setSimulation] = useState(null);
  const [teamDelta, setTeamDelta] = useState(2);
  const [deadlineDelta, setDeadlineDelta] = useState(0);
  const [scopeDelta, setScopeDelta] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    api.listProjects()
      .then(setProjects)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  async function ask(q) {
    if (!projectId) return;
    setAsking(true);
    setError('');
    try {
      setResult(await api.studioAsk(projectId, q));
    } catch (err) {
      setError(err.message);
    } finally {
      setAsking(false);
    }
  }

  async function simulate() {
    if (!projectId) return;
    setSimulating(true);
    setError('');
    try {
      setSimulation(await api.studioSimulate(projectId, {
        teamSizeDelta: teamDelta,
        deadlineDaysDelta: deadlineDelta,
        scopeChangesDelta: scopeDelta,
      }));
    } catch (err) {
      setError(err.message);
    } finally {
      setSimulating(false);
    }
  }

  useEffect(() => {
    setResult(null);
    setSimulation(null);
  }, [projectId]);

  if (loading) return <LoadingState message="Loading Decision Studio…" />;

  const rec = result?.recommendation;

  return (
    <div>
      <PageHeader
        eyebrow="Decide"
        title="DECISION STUDIO — Recommendations"
        subtitle="One AI assistant: it answers from this project's real data — its FORECAST, its INSIGHT summary and similar past decisions from Memory. If the LLM API is unavailable, it falls back to a templated recommendation built from the same data — never a generic answer."
      />

      {error && <div className="alert alert-danger">{error}</div>}

      <div className="card mb-4">
        <div className="card-body">
          <label className="form-label" htmlFor="studio-project">Pick a project</label>
          <select
            id="studio-project"
            className="form-select mb-3"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
          >
            <option value="">Pick a project…</option>
            {projects.map((p) => (
              <option key={p._id} value={p._id}>{p.name} ({p.status})</option>
            ))}
          </select>
          <label className="form-label" htmlFor="studio-question">Ask a question</label>
          <div className="input-group">
            <input
              id="studio-question"
              className="form-control"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="How can I reduce delay on this project?"
            />
            <button className="btn btn-primary" disabled={!projectId || asking} onClick={() => ask(question)}>
              {asking ? 'Thinking…' : 'Ask'}
            </button>
          </div>
          <p className="small text-muted mt-2 mb-0">
            Try: “How can I reduce delay?”, “Why is this project at risk?”, “Should I add developers?”
          </p>
        </div>
      </div>

      {result && result.abstained && (
        <div className="card mb-4 border-warning">
          <div className="card-body">
            <h2 className="h5">No recommendation — nothing to base it on</h2>
            <p className="mb-0">{result.abstentionMessage}</p>
            <p className="small text-muted mt-2 mb-0">
              FORECAST for {result.project.name}: {result.forecast.successProbability}% success,{' '}
              {result.forecast.riskLevel} risk, {result.forecast.predictedDays} predicted days.
              The forecast still stands — but without a past decision in Memory, Studio will not
              invent a recommendation from it.
            </p>
          </div>
        </div>
      )}

      {result && rec && (
        <div className="card mb-4 border-primary">
          <div className="card-body">
            <div className="d-flex justify-content-between align-items-start">
              <h2 className="h5">Recommendation — {result.project.name}</h2>
              <span className={`badge ${result.source === 'llm' ? 'bg-primary' : 'bg-secondary'}`}>
                {result.source === 'llm' ? 'AI Synthesis' : 'Templated fallback'}
              </span>
            </div>
            {result.llmNote && <p className="small text-muted">{result.llmNote}</p>}
            <dl className="mb-3">
              <dt>Action</dt>
              <dd>{rec.action}</dd>
              <dt>Why</dt>
              <dd>{rec.why}</dd>
              <dt>Expected improvement</dt>
              <dd>{rec.expectedImprovement || '—'}</dd>
              <dt>Risk if ignored</dt>
              <dd>{rec.riskIfIgnored || '—'}</dd>
            </dl>
            <p className="small text-muted mb-2">
              FORECAST: {result.forecast.successProbability}% success, {result.forecast.riskLevel} risk,{' '}
              {result.forecast.predictedDays} predicted days ({result.forecast.modelUsed}).
              {result.insight ? ` INSIGHT: ${result.insight}` : ''}
            </p>
            {(result.citations?.length > 0 || result.similarDecisions?.length > 0) && (
              <div>
                <strong className="small">Sources — past decisions this is based on:</strong>
                <ul className="small mb-0">
                  {(result.citations?.length ? result.citations : result.similarDecisions).map((d) => (
                    <li key={d.id}>
                      <Link to={`/continuum/${d.id}`}>“{d.title}”</Link>
                      {' '}({d.projectName}, {d.category}) — outcome: {d.outcome}
                      {d.reason ? ` — ${d.reason}` : ''}
                    </li>
                  ))}
                </ul>
                <p className="small text-muted mb-0 mt-1">
                  {result.source === 'llm'
                    ? 'AI Synthesis — generated by the LLM from the project data and the sources above.'
                    : 'Templated synthesis — built from the project data and the sources above, no LLM involved.'}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-body">
          <span className="module-tag" style={{ '--module-colour': '#6c7cff' }}>CATALYST — Scenario Workspace</span>
          <h2 className="h5 mt-2">CATALYST — Scenario Simulator</h2>
          <p className="text-muted">
            Change a variable and re-run the FORECAST calculation to compare the baseline against the
            simulated outcome. This is arithmetic through the prediction model, not a Digital Twin —
            and there are no saved scenarios.
          </p>
          <div className="row g-3">
            <div className="col-md-4">
              <label className="form-label" htmlFor="sim-team">
                Team size change: <strong>{teamDelta > 0 ? `+${teamDelta}` : teamDelta} developer(s)</strong>
              </label>
              <input
                id="sim-team" type="range" className="form-range" min="-2" max="5" step="1"
                value={teamDelta} onChange={(e) => setTeamDelta(Number(e.target.value))}
              />
            </div>
            <div className="col-md-4">
              <label className="form-label" htmlFor="sim-deadline">
                Deadline change: <strong>{deadlineDelta > 0 ? `+${deadlineDelta}` : deadlineDelta} day(s)</strong>
              </label>
              <input
                id="sim-deadline" type="range" className="form-range" min="-14" max="30" step="1"
                value={deadlineDelta} onChange={(e) => setDeadlineDelta(Number(e.target.value))}
              />
            </div>
            <div className="col-md-4">
              <label className="form-label" htmlFor="sim-scope">
                Scope change: <strong>{scopeDelta > 0 ? `+${scopeDelta}` : scopeDelta} change(s)</strong>
              </label>
              <input
                id="sim-scope" type="range" className="form-range" min="-3" max="5" step="1"
                value={scopeDelta} onChange={(e) => setScopeDelta(Number(e.target.value))}
              />
            </div>
          </div>
          <button className="btn btn-outline-primary mt-2" disabled={!projectId || simulating} onClick={simulate}>
            {simulating ? 'Simulating…' : 'Run simulation'}
          </button>
          {simulation && (
            <div className="mt-3">
              <div className="compare-grid">
                <div className="compare-card">
                  <div className="compare-card__label">Baseline — before</div>
                  <div className="compare-card__value">{simulation.current.successProbability}% success</div>
                  <p className="mb-0 small text-muted">
                    {simulation.current.predictedDays} predicted days ({simulation.current.riskLevel} risk)
                  </p>
                </div>
                <div className="compare-card compare-card--simulated">
                  <div className="compare-card__label">Simulated — after</div>
                  <div className="compare-card__value">{simulation.simulated.successProbability}% success</div>
                  <p className="mb-1 small text-muted">
                    {simulation.simulated.predictedDays} predicted days ({simulation.simulated.riskLevel} risk)
                  </p>
                  <p className="mb-0">
                    <span className={`compare-card__delta ${simulation.successChange > 0 ? 'compare-card__delta--up' : simulation.successChange < 0 ? 'compare-card__delta--down' : 'compare-card__delta--flat'}`}>
                      {simulation.successChange > 0 ? `+${simulation.successChange}%` : `${simulation.successChange}%`} success
                    </span>
                    {' · '}
                    <span className={`compare-card__delta ${simulation.daysSaved > 0 ? 'compare-card__delta--up' : simulation.daysSaved < 0 ? 'compare-card__delta--down' : 'compare-card__delta--flat'}`}>
                      {simulation.daysSaved > 0 ? `${simulation.daysSaved} day(s) saved` : simulation.daysSaved < 0 ? `${-simulation.daysSaved} extra day(s)` : 'no change in days'}
                    </span>
                  </p>
                </div>
              </div>
              <p className="mt-2 mb-0 small">
                {simulation.daysSaved > 0
                  ? `That saves ${simulation.daysSaved} day(s) and moves success by ${simulation.successChange > 0 ? '+' : ''}${simulation.successChange}%.`
                  : simulation.daysSaved < 0
                    ? `That costs ${-simulation.daysSaved} extra day(s) and moves success by ${simulation.successChange}%.`
                    : 'No change in predicted completion — the delay is driven by something other than these variables.'}
              </p>
              <p className="small text-muted mb-0">Simulated predictions are not saved.</p>
            </div>
          )}
          <p className="small mt-3 mb-0">
            <Link to="/forecast">Open FORECAST</Link> for the full prediction history and accuracy.
          </p>
        </div>
      </div>
    </div>
  );
}
