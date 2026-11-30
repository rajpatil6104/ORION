import { Link } from 'react-router-dom';
import PageHeader from '../components/PageHeader';

// Help: a plain explanation of what each module does, with links only to
// real documentation in the repo (GitHub). No fake links.
const REPO = 'https://github.com/rajpatil6104/ORION';

const MODULES = [
  {
    name: 'Overview',
    to: '/',
    what: 'The whole organisation at a glance: active projects, employees, open tasks, completion, at-risk projects and recorded decisions — all computed from live data. No trends are shown unless they can be computed from real data.',
  },
  {
    name: 'NEXUS — Operations',
    to: '/projects',
    what: 'Projects, teams, employees, clients, milestones and tasks. Projects carry tabs for their tasks, milestones, decisions and predictions. Tasks move between To do, In progress, Done and Blocked; milestones are tracked per project and overdue is derived from the target date.',
  },
  {
    name: 'CONTINUUM — Institutional Memory',
    to: '/continuum',
    what: 'Every decision, its reason, who approved it and whether it worked. The reason can never be edited after recording — only the outcome is updated, so the memory stays honest. Search is relevance-ranked over title, description and reason.',
  },
  {
    name: 'INSIGHT — Analytics',
    to: '/insight',
    what: 'Why projects are delayed, performance by team and who is overloaded — computed by the Python analysis service from the real project, task and decision data. Change the data and the numbers move.',
  },
  {
    name: 'FORECAST — Risk Intelligence',
    to: '/forecast',
    what: 'Success probability, risk level and predicted completion per project, from the rule-based baseline first and the trained ML models when train.py has been run. Every prediction is saved, so predicted vs actual can be compared later. Predictions are estimates, not guaranteed outcomes.',
  },
  {
    name: 'CATALYST — Simulations (Decision Studio)',
    to: '/studio',
    what: 'The CATALYST scenario workspace lives in Decision Studio: change team size, deadline or scope and re-run the FORECAST calculation to compare baseline vs simulated. Simulated predictions are not saved. This is arithmetic through the prediction model, not a Digital Twin.',
  },
  {
    name: 'MIRA — Memory Assistant',
    to: '/ai/mira',
    what: 'Ask about lessons learned, similar historical experiences, relevant knowledge, previous decisions and recurring problems. MIRA answers from CONTINUUM and cites the past decisions it used.',
  },
  {
    name: 'LEO — Analysis Assistant',
    to: '/ai/leo',
    what: 'Ask about project status, delay causes, major risks, timeline-change factors and option comparison. LEO analyses the project from FORECAST, INSIGHT and similar past decisions.',
  },
];

export default function Help() {
  return (
    <div>
      <PageHeader
        eyebrow="Workspace"
        title="Help — how ORION works"
        subtitle="ORION is an Organizational Intelligence Platform: Remember. Analyze. Predict. Decide. Each module below does one of those four things."
      />

      <div className="row g-3">
        {MODULES.map((m) => (
          <div className="col-md-6" key={m.name}>
            <div className="card h-100">
              <div className="card-body">
                <h2 className="h5">
                  <Link to={m.to}>{m.name}</Link>
                </h2>
                <p className="mb-0">{m.what}</p>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="card mt-3">
        <div className="card-body">
          <h2 className="h5">Documentation in the repository</h2>
          <ul className="mb-0">
            <li>
              <a href={`${REPO}/blob/main/README.md`} target="_blank" rel="noreferrer">README — setup, run and project overview</a>
            </li>
            <li>
              <a href={`${REPO}/blob/main/docs/risk-formula.md`} target="_blank" rel="noreferrer">Risk formula — how risk levels are computed (high ≥ 60 / medium ≥ 35)</a>
            </li>
            <li>
              <a href={`${REPO}/blob/main/docs/access-control.md`} target="_blank" rel="noreferrer">Access control — who can do what (record-level scoping limits)</a>
            </li>
            <li>
              <a href={`${REPO}/blob/main/docs/adr`} target="_blank" rel="noreferrer">Architecture decisions (ADR)</a>
            </li>
          </ul>
          <p className="small text-muted mt-3 mb-0">
            Search (Ctrl+K) finds projects, tasks, employees, clients, teams and decisions. The bell shows
            overdue tasks, at-risk projects, milestones due within 14 days and decisions waiting for an
            outcome — computed live each time you open it.
          </p>
        </div>
      </div>
    </div>
  );
}
