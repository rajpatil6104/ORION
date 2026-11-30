import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api from '../services/api';
import PageHeader from '../components/PageHeader';
import LoadingState from '../components/LoadingState';
import { useAuth } from '../context/AuthContext';
import DecisionForm from '../components/DecisionForm';

function formatDate(value) {
  return value ? new Date(value).toLocaleDateString() : '—';
}

// Inline "Did it work?" editor — outcome + notes only; the reason is
// deliberately not editable (Phase 3 outcome flow).
function OutcomeEditor({ decision, onSaved, onError }) {
  const [outcome, setOutcome] = useState(decision.outcome);
  const [outcomeNotes, setOutcomeNotes] = useState(decision.outcomeNotes || '');
  const [saving, setSaving] = useState(false);
  async function save() {
    setSaving(true);
    try {
      const updated = await api.updateDecision(decision._id, { outcome, outcomeNotes });
      onSaved(updated);
    } catch (err) {
      onError(err.message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="row g-2 mt-2">
      <div className="col-md-3">
        <select className="form-select form-select-sm" value={outcome}
          onChange={(e) => setOutcome(e.target.value)}>
          {['pending', 'worked', 'partly', 'failed'].map((o) => (
            <option key={o} value={o}>{o}</option>
          ))}
        </select>
      </div>
      <div className="col-md-7">
        <input className="form-control form-control-sm" placeholder="Outcome notes — what actually happened?"
          value={outcomeNotes} onChange={(e) => setOutcomeNotes(e.target.value)} />
      </div>
      <div className="col-md-2">
        <button className="btn btn-sm btn-outline-primary w-100" onClick={save} disabled={saving}>
          Save outcome
        </button>
      </div>
    </div>
  );
}

export default function ProjectDetail() {
  const { id } = useParams();
  const { canManage } = useAuth();
  const [tab, setTab] = useState('tasks');
  const [data, setData] = useState(null);
  const [employees, setEmployees] = useState([]);
  const [users, setUsers] = useState([]);
  const [closure, setClosure] = useState(null);
  const [milestones, setMilestones] = useState([]);
  const [tracker, setTracker] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [taskForm, setTaskForm] = useState({ title: '', assignedTo: '', status: 'todo', priority: 'medium', dueDate: '', milestoneId: '' });
  const [milestoneForm, setMilestoneForm] = useState({ title: '', description: '', targetDate: '', status: 'planned', owner: '' });
  const [editingMilestone, setEditingMilestone] = useState(null);

  function load() {
    setLoading(true);
    Promise.all([
      api.getProjectTimeline(id),
      api.listEmployees(),
      api.closureDecisions(id),
      api.getProjectMilestones(id),
    ])
      .then(([timeline, emps, clos, ms]) => {
        setData(timeline);
        setEmployees(emps);
        setClosure(clos);
        setMilestones(ms.milestones || []);
        setTracker(ms.tracker || null);
        if (canManage) return api.listUsers().then(setUsers).catch(() => {});
        return null;
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }

  function handleDecisionSaved(updated) {
    setData((prev) => prev && ({
      ...prev,
      decisions: prev.decisions.map((d) => (d._id === updated._id ? updated : d)),
    }));
    api.closureDecisions(id).then(setClosure).catch(() => {});
  }

  useEffect(load, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleTaskStatus(task, nextStatus) {
    try {
      await api.updateTask(task._id, { status: nextStatus });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleTaskCreate(e) {
    e.preventDefault();
    setError('');
    try {
      await api.createTask({
        ...taskForm,
        projectId: id,
        assignedTo: taskForm.assignedTo || null,
        milestoneId: taskForm.milestoneId || null,
      });
      setTaskForm({ title: '', assignedTo: '', status: 'todo', priority: 'medium', dueDate: '', milestoneId: '' });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  function openMilestoneEdit(m) {
    setEditingMilestone(m);
    setMilestoneForm({
      title: m.title,
      description: m.description || '',
      targetDate: m.targetDate ? m.targetDate.slice(0, 10) : '',
      status: m.status,
      owner: m.owner?._id || m.owner || '',
    });
  }

  function resetMilestoneForm() {
    setEditingMilestone(null);
    setMilestoneForm({ title: '', description: '', targetDate: '', status: 'planned', owner: '' });
  }

  async function handleMilestoneCreate(e) {
    e.preventDefault();
    setError('');
    try {
      const payload = {
        ...milestoneForm,
        projectId: id,
        owner: milestoneForm.owner || null,
      };
      if (editingMilestone) await api.updateMilestone(editingMilestone._id, payload);
      else await api.createMilestone(payload);
      resetMilestoneForm();
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleMilestoneComplete(m) {
    try {
      await api.updateMilestone(m._id, { status: 'completed' });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleMilestoneDelete(m) {
    if (!window.confirm(`Delete milestone "${m.title}"? Its tasks are unlinked, not deleted.`)) return;
    try {
      await api.deleteMilestone(m._id);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  if (loading) return <LoadingState message="Loading project…" />;
  if (error) return <div className="alert alert-danger">{error}</div>;
  if (!data) return null;

  const { project, tasks, decisions, predictions } = data;
  const nextStatus = { todo: 'in-progress', 'in-progress': 'done', done: 'todo', blocked: 'in-progress' };

  return (
    <div>
      <Link to="/projects" className="small fw-semibold">← All projects</Link>
      <PageHeader
        eyebrow="Project"
        title={project.name}
        subtitle={
          <>
            {project.description || 'No description.'}
            <span className="d-block small mt-1">
              {project.status} · {project.priority} priority · {project.progress}% complete ·{' '}
              {formatDate(project.startDate)} → {formatDate(project.plannedEndDate)} · Manager:{' '}
              {project.managerId?.name || '—'}
              {project.clientId ? (
                <>
                  {' '}· Client: <Link to={`/clients/${project.clientId._id}`}>{project.clientId.name}</Link>
                </>
              ) : (
                ' · Internal initiative (no client)'
              )}
            </span>
          </>
        }
      />
      <div className="progress mb-4" role="progressbar" aria-valuenow={project.progress} aria-valuemin="0" aria-valuemax="100">
        <div className="progress-bar" style={{ width: `${project.progress}%` }} />
      </div>

      <ul className="nav nav-tabs mb-3">
        {['tasks', 'milestones', 'decisions', 'predictions'].map((t) => (
          <li className="nav-item" key={t}>
            <button className={`nav-link ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>
              {t === 'tasks' ? `Tasks (${tasks.length})` : t === 'milestones' ? `Milestones (${milestones.length})` : t === 'decisions' ? `Decisions (${decisions.length})` : `Predictions (${predictions.length})`}
            </button>
          </li>
        ))}
      </ul>

      {tab === 'tasks' && (
        <div>
          {canManage && (
            <form className="row g-2 mb-3" onSubmit={handleTaskCreate}>
              <div className="col-md-4">
                <input className="form-control" placeholder="New task title" value={taskForm.title}
                  onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })} required />
              </div>
              <div className="col-md-3">
                <select className="form-select" value={taskForm.assignedTo}
                  onChange={(e) => setTaskForm({ ...taskForm, assignedTo: e.target.value })}>
                  <option value="">Unassigned</option>
                  {employees.map((emp) => (
                    <option key={emp._id} value={emp._id}>{emp.name}</option>
                  ))}
                </select>
              </div>
              <div className="col-md-2">
                <input type="date" className="form-control" value={taskForm.dueDate}
                  onChange={(e) => setTaskForm({ ...taskForm, dueDate: e.target.value })} />
              </div>
              <div className="col-md-2">
                <select className="form-select" value={taskForm.milestoneId}
                  onChange={(e) => setTaskForm({ ...taskForm, milestoneId: e.target.value })}>
                  <option value="">No milestone</option>
                  {milestones.map((m) => (
                    <option key={m._id} value={m._id}>{m.title}</option>
                  ))}
                </select>
              </div>
              <div className="col-md-2">
                <select className="form-select" value={taskForm.priority}
                  onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value })}>
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
              </div>
              <div className="col-md-1">
                <button className="btn btn-primary w-100" type="submit">Add</button>
              </div>
            </form>
          )}
          {tasks.length === 0 ? (
            <p className="text-muted">No tasks yet.</p>
          ) : (
            <div className="table-responsive">
              <table className="table align-middle">
                <thead><tr><th>Task</th><th>Assigned to</th><th>Milestone</th><th>Due</th><th>Status</th><th /></tr></thead>
                <tbody>
                  {tasks.map((t) => (
                    <tr key={t._id}>
                      <td>{t.title}</td>
                      <td>{t.assignedTo?.name || 'Unassigned'}</td>
                      <td>{t.milestoneId?.title || '—'}</td>
                      <td>{formatDate(t.dueDate)}</td>
                      <td><span className="badge bg-secondary">{t.status}</span></td>
                      <td className="text-end">
                        <button className="btn btn-sm btn-outline-primary"
                          onClick={() => handleTaskStatus(t, nextStatus[t.status])}>
                          → {nextStatus[t.status]}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'milestones' && (
        <div>
          {tracker && (
            <div className="mb-3">
              <div className="d-flex justify-content-between small mb-1">
                <span>
                  {tracker.completed} of {tracker.total} milestones complete
                  {tracker.overdue > 0 && ` · ${tracker.overdue} overdue`}
                  {tracker.upcoming > 0 && ` · ${tracker.upcoming} due within 14 days`}
                </span>
                <span>{tracker.percentComplete}%</span>
              </div>
              <div className="progress" role="progressbar" aria-valuenow={tracker.percentComplete} aria-valuemin="0" aria-valuemax="100">
                <div className="progress-bar" style={{ width: `${tracker.percentComplete}%` }} />
              </div>
            </div>
          )}
          {canManage && (
            <form className="row g-2 mb-3" onSubmit={handleMilestoneCreate}>
              <div className="col-md-3">
                <input className="form-control" placeholder="Milestone title" value={milestoneForm.title}
                  onChange={(e) => setMilestoneForm({ ...milestoneForm, title: e.target.value })} required />
              </div>
              <div className="col-md-3">
                <input className="form-control" placeholder="Description (optional)" value={milestoneForm.description}
                  onChange={(e) => setMilestoneForm({ ...milestoneForm, description: e.target.value })} />
              </div>
              <div className="col-md-2">
                <input type="date" className="form-control" value={milestoneForm.targetDate}
                  onChange={(e) => setMilestoneForm({ ...milestoneForm, targetDate: e.target.value })} required />
              </div>
              <div className="col-md-2">
                <select className="form-select" value={milestoneForm.owner}
                  onChange={(e) => setMilestoneForm({ ...milestoneForm, owner: e.target.value })}>
                  <option value="">No owner</option>
                  {employees.map((emp) => (
                    <option key={emp._id} value={emp._id}>{emp.name}</option>
                  ))}
                </select>
              </div>
              <div className="col-md-1">
                <select className="form-select" value={milestoneForm.status}
                  onChange={(e) => setMilestoneForm({ ...milestoneForm, status: e.target.value })}>
                  <option value="planned">Planned</option>
                  <option value="in-progress">In progress</option>
                  <option value="completed">Completed</option>
                </select>
              </div>
              <div className="col-md-1">
                <button className="btn btn-primary w-100" type="submit">
                  {editingMilestone ? 'Save' : 'Add'}
                </button>
              </div>
              {editingMilestone && (
                <div className="col-12">
                  <button className="btn btn-sm btn-outline-secondary" type="button" onClick={resetMilestoneForm}>
                    Cancel editing “{editingMilestone.title}”
                  </button>
                </div>
              )}
            </form>
          )}
          {milestones.length === 0 ? (
            <p className="text-muted">No milestones yet — add the first one above.</p>
          ) : (
            <div className="table-responsive">
              <table className="table align-middle">
                <thead><tr><th>#</th><th>Milestone</th><th>Target date</th><th>Owner</th><th>Status</th><th /></tr></thead>
                <tbody>
                  {milestones.map((m, i) => (
                    <tr key={m._id}>
                      <td>{m.order || i + 1}</td>
                      <td>
                        {m.title}
                        {m.description && <span className="text-muted small d-block">{m.description}</span>}
                      </td>
                      <td>{formatDate(m.targetDate)}</td>
                      <td>{m.owner?.name || '—'}</td>
                      <td>
                        <span className={`badge ${m.effectiveStatus === 'completed' ? 'bg-success' : m.effectiveStatus === 'overdue' ? 'bg-danger' : m.effectiveStatus === 'in-progress' ? 'bg-primary' : 'bg-secondary'}`}>
                          {m.effectiveStatus}
                        </span>
                      </td>
                      <td className="text-end">
                        {canManage && m.status !== 'completed' && (
                          <button className="btn btn-sm btn-outline-primary me-2" onClick={() => handleMilestoneComplete(m)}>
                            Mark complete
                          </button>
                        )}
                        {canManage && (
                          <button className="btn btn-sm btn-outline-secondary me-2" onClick={() => openMilestoneEdit(m)}>
                            Edit
                          </button>
                        )}
                        {canManage && (
                          <button className="btn btn-sm btn-outline-danger" onClick={() => handleMilestoneDelete(m)}>
                            Delete
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="small mt-3">
            <Link to="/milestones">View all milestones</Link> across projects, as a table or timeline.
          </p>
        </div>
      )}

      {tab === 'decisions' && (
        <div>
          {['completed', 'cancelled'].includes(project.status) && closure && closure.pendingCount > 0 && (
            <div className="alert alert-warning">
              This project is {project.status}, but {closure.pendingCount} decision
              {closure.pendingCount === 1 ? '' : 's'} still waiting for an outcome.
              Fill in “Did it work?” below so Memory learns from this project.
            </div>
          )}
          {canManage && (
            <DecisionForm
              projects={[project]}
              users={users}
              defaultProjectId={id}
              onCreated={() => load()}
            />
          )}
          {decisions.length === 0 ? (
            <p className="text-muted">
              No decisions recorded for this project yet. Use the form above to record the first one.
            </p>
          ) : (
            <ul className="list-group">
              {decisions.map((d) => (
                <li className="list-group-item" key={d._id}>
                  <strong>{d.title}</strong> <span className="badge bg-secondary ms-1">{d.category}</span>{' '}
                  <span className="badge bg-light text-dark">outcome: {d.outcome}</span>
                  <span className="d-block small text-muted">
                    Reason: {d.reason}
                    {d.decidedBy?.name ? ` · Decided by ${d.decidedBy.name}` : ''}
                    {d.approvedBy?.name ? ` · Approved by ${d.approvedBy.name}` : ''}
                  </span>
                  {d.outcomeNotes && <span className="d-block small">Outcome notes: {d.outcomeNotes}</span>}
                  {canManage && (
                    <OutcomeEditor decision={d} onSaved={handleDecisionSaved} onError={setError} />
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="small mt-3">
            <Link to="/continuum">Open CONTINUUM</Link> to search all decisions and find similar past cases.
          </p>
        </div>
      )}

      {tab === 'predictions' && (
        <div>
          {predictions.length === 0 ? (
            <p className="text-muted">
              No predictions saved for this project yet. Run one from the{' '}
              <Link to="/forecast">FORECAST page</Link> — it is saved automatically.
            </p>
          ) : (
            <ul className="list-group">
              {predictions.map((p) => (
                <li className="list-group-item" key={p._id}>
                  {p.successProbability}% success · {p.riskLevel} risk · {p.predictedDays} days ({p.modelUsed})
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
