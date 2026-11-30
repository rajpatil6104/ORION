import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import PageHeader from './PageHeader';
import LoadingState from './LoadingState';

// Shared chat UI for MIRA and LEO. Both use the SAME real backend —
// POST /api/studio/ask (+ recommendations) — with different identities,
// suggested prompts and context wording. There is no separate MIRA/LEO
// backend. Conversation history is NOT persisted: only the current
// session is shown, and the page says so.
const COPILOTS = {
  mira: {
    name: 'MIRA',
    avatar: 'M',
    role: 'Memory Assistant — lessons from past decisions',
    eyebrow: 'AI · Memory',
    subtitle:
      'MIRA answers from CONTINUUM — similar historical experiences, relevant knowledge, previous decisions and recurring problems. Every answer cites the past decisions it is based on.',
    prompts: [
      'What lessons can we learn from similar past projects?',
      'What similar historical experiences apply to this project?',
      'What relevant knowledge exists about this kind of work?',
      'Which previous decisions should I look at before deciding?',
      'What recurring problems keep appearing in our decisions?',
    ],
  },
  leo: {
    name: 'LEO',
    avatar: 'L',
    role: 'Analysis Assistant — project status, delays and risks',
    eyebrow: 'AI · Analysis',
    subtitle:
      'LEO analyses the project itself — current status, delay causes, major risks, timeline-change factors and option comparison — from FORECAST, INSIGHT and similar past decisions.',
    prompts: [
      'Analyse the current status of this project.',
      'What is causing the delay on this project?',
      'What are the major risks for this project?',
      'What factors could change the timeline?',
      'Compare my options: add developers vs extend the deadline.',
    ],
  },
};

export default function Copilot({ copilot }) {
  const config = COPILOTS[copilot];
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectId] = useState('');
  const [question, setQuestion] = useState(config.prompts[0]);
  const [messages, setMessages] = useState([]);
  const [recommendations, setRecommendations] = useState(null);
  const [loading, setLoading] = useState(true);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .listProjects()
      .then(setProjects)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    setMessages([]);
    setRecommendations(null);
  }, [projectId]);

  async function ask(q) {
    if (!projectId || !q.trim()) return;
    setAsking(true);
    setError('');
    const userMsg = { who: 'you', text: q };
    setMessages((m) => [...m, userMsg]);
    try {
      const result = await api.studioAsk(projectId, q);
      const rec = result?.recommendation;
      const text = result?.abstained
        ? `${result.abstentionMessage || 'No recommendation — nothing to base it on.'}\n\nFORECAST for ${result.project?.name || 'this project'}: ${result.forecast?.successProbability}% success, ${result.forecast?.riskLevel} risk, ${result.forecast?.predictedDays} predicted days. The forecast still stands — but without a past decision in Memory, no recommendation is invented from it.`
        : rec
          ? `Action: ${rec.action}\n\nWhy: ${rec.why}\n\nExpected improvement: ${rec.expectedImprovement || '—'}\n\nRisk if ignored: ${rec.riskIfIgnored || '—'}\n\nFORECAST: ${result.forecast?.successProbability}% success, ${result.forecast?.riskLevel} risk, ${result.forecast?.predictedDays} predicted days (${result.forecast?.modelUsed}).${result.insight ? ` INSIGHT: ${result.insight}` : ''}`
          : 'No recommendation returned.';
      setMessages((m) => [
        ...m,
        {
          who: config.name,
          text,
          source: result?.source,
          llmNote: result?.llmNote,
          citations: result?.citations?.length ? result.citations : result?.similarDecisions,
          projectName: result?.project?.name,
        },
      ]);
    } catch (err) {
      setError(err.message);
      setMessages((m) => [...m, { who: config.name, text: `I could not answer that: ${err.message}`, error: true }]);
    } finally {
      setAsking(false);
    }
  }

  async function loadRecommendations() {
    if (!projectId) return;
    setError('');
    try {
      setRecommendations(await api.studioRecommendations(projectId));
    } catch (err) {
      setError(err.message);
    }
  }

  function copyResponse(text) {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
  }

  if (loading) return <LoadingState message={`Loading ${config.name}…`} />;

  const selected = projects.find((p) => p._id === projectId);

  return (
    <div className="copilot">
      <PageHeader eyebrow={config.eyebrow} title={`${config.name} — ${config.role}`} subtitle={config.subtitle} />

      <div className="card">
        <div className="card-body">
          <div className="copilot__identity mb-3">
            <span className={`copilot__avatar copilot__avatar--${copilot}`} aria-hidden="true">{config.avatar}</span>
            <div>
              <div className="copilot__name">{config.name}</div>
              <div className="copilot__role">{config.role}</div>
            </div>
          </div>

          <label className="form-label" htmlFor="copilot-project">Pick a project</label>
          <select
            id="copilot-project"
            className="form-select mb-3"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
          >
            <option value="">Pick a project…</option>
            {projects.map((p) => (
              <option key={p._id} value={p._id}>{p.name} ({p.status})</option>
            ))}
          </select>

          <div className="prompt-chips mb-3" aria-label="Suggested prompts">
            {config.prompts.map((p) => (
              <button key={p} type="button" className="prompt-chip" onClick={() => setQuestion(p)}>
                {p}
              </button>
            ))}
          </div>

          <label className="form-label" htmlFor="copilot-question">Ask {config.name}</label>
          <div className="input-group">
            <input
              id="copilot-question"
              className="form-control"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') ask(question);
              }}
              placeholder="Ask a question about this project…"
            />
            <button className="btn btn-primary" disabled={!projectId || asking} onClick={() => ask(question)}>
              {asking ? 'Thinking…' : 'Ask'}
            </button>
          </div>
          {selected && (
            <button className="btn btn-link btn-sm p-0 mt-2" type="button" onClick={loadRecommendations}>
              Show the standing recommendation for {selected.name} (no question needed)
            </button>
          )}
          <p className="small text-muted mt-2 mb-0">
            Answers come from this project's real data — its FORECAST, its INSIGHT summary and similar past
            decisions from Memory. If the LLM API is unavailable, a templated recommendation built from the
            same data is used instead — never a generic answer. Conversation history is not saved yet: this
            session only, it disappears when you leave the page.
          </p>
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}

      {recommendations?.recommendation && (
        <div className="card">
          <div className="card-body">
            <h2 className="h5">Standing recommendation — {selected?.name}</h2>
            <p className="mb-1"><strong>Action:</strong> {recommendations.recommendation.action}</p>
            <p className="mb-0"><strong>Why:</strong> {recommendations.recommendation.why}</p>
          </div>
        </div>
      )}

      <div className="chat-thread" aria-live="polite">
        {messages.length === 0 && (
          <p className="text-muted">
            No questions asked yet this session. Pick a project above and ask {config.name} — or tap a suggested prompt.
          </p>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`chat-msg ${m.who === 'you' ? 'chat-msg--user' : ''}`}>
            <div className="chat-msg__who">{m.who === 'you' ? 'You' : `${config.name}${m.source ? ` · ${m.source === 'llm' ? 'AI Synthesis' : 'Templated synthesis'}` : ''}`}</div>
            <div className="chat-msg__body">{m.text}</div>
            {m.llmNote && <p className="small text-muted mt-2 mb-0">{m.llmNote}</p>}
            {m.citations?.length > 0 && (
              <div className="chat-sources">
                <div className="chat-sources__title">Sources — past decisions this is based on</div>
                <ul className="small mb-0">
                  {m.citations.map((d) => (
                    <li key={d.id}>
                      <Link to={`/continuum/${d.id}`}>“{d.title}”</Link>
                      {' '}({d.projectName}, {d.category}) — outcome: {d.outcome}
                      {d.reason ? ` — ${d.reason}` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {m.who !== 'you' && !m.error && (
              <button className="btn btn-sm btn-outline-secondary mt-2" type="button" onClick={() => copyResponse(m.text)}>
                Copy response
              </button>
            )}
          </div>
        ))}
        {asking && <LoadingState message={`${config.name} is thinking…`} />}
      </div>
    </div>
  );
}
