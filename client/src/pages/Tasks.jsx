import { useEffect, useState } from 'react';
import api from '../services/api';
import PageHeader from '../components/PageHeader';
import LoadingState from '../components/LoadingState';
import EmptyState from '../components/EmptyState';
import { useAuth } from '../context/AuthContext';

function formatDate(value) {
  return value ? new Date(value).toLocaleDateString() : '—';
}

const NEXT_STATUS = { todo: 'in-progress', 'in-progress': 'done', done: 'todo', blocked: 'in-progress' };

export default function Tasks() {
  const { user } = useAuth();
  const [tasks, setTasks] = useState([]);
  const [projects, setProjects] = useState([]);
  const [milestones, setMilestones] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [mineOnly, setMineOnly] = useState(false);
  const [view, setView] = useState('table');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  function load() {
    setLoading(true);
    Promise.all([
      api.listTasks({
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(projectFilter ? { projectId: projectFilter } : {}),
      }),
      api.listProjects(),
      api.listMilestones({ ...(projectFilter ? { projectId: projectFilter } : {}) }),
    ])
      .then(([t, p, m]) => {
        setTasks(t);
        setProjects(p);
        setMilestones(m);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }

  useEffect(load, [statusFilter, projectFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleStatus(task, nextStatus) {
    try {
      await api.updateTask(task._id, { status: nextStatus });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleMilestone(task, milestoneId) {
    try {
      await api.updateTask(task._id, { milestoneId: milestoneId || null });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  // "My tasks" = tasks assigned to the employee record linked to this user.
  const visible = mineOnly && user?.employeeId
    ? tasks.filter((t) => String(t.assignedTo?._id || t.assignedTo) === String(user.employeeId))
    : tasks;

  return (
    <div>
      <PageHeader
        eyebrow="NEXUS"
        title="Tasks"
        subtitle="Tasks assigned to you and your team — update status in one click, in a table or on a Kanban board."
        actions={(
          <span className="view-toggle" role="group" aria-label="Task view">
            <button type="button" className={view === 'table' ? 'active' : ''} onClick={() => setView('table')} aria-pressed={view === 'table'}>Table</button>
            <button type="button" className={view === 'kanban' ? 'active' : ''} onClick={() => setView('kanban')} aria-pressed={view === 'kanban'}>Kanban</button>
          </span>
        )}
      />
      {error && <div className="alert alert-danger">{error}</div>}

      <div className="row g-2 mb-3">
        <div className="col-md-3">
          <select className="form-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All statuses</option>
            <option value="todo">To do</option>
            <option value="in-progress">In progress</option>
            <option value="done">Done</option>
            <option value="blocked">Blocked</option>
          </select>
        </div>
        <div className="col-md-4">
          <select className="form-select" value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}>
            <option value="">All projects</option>
            {projects.map((p) => (
              <option key={p._id} value={p._id}>{p.name}</option>
            ))}
          </select>
        </div>
        {user?.employeeId && (
          <div className="col-md-3 form-check mt-2">
            <input
              id="mine-only"
              className="form-check-input"
              type="checkbox"
              checked={mineOnly}
              onChange={(e) => setMineOnly(e.target.checked)}
            />
            <label className="form-check-label" htmlFor="mine-only">Only tasks assigned to me</label>
          </div>
        )}
      </div>

      {loading ? (
        <LoadingState message="Loading tasks…" />
      ) : visible.length === 0 ? (
        <EmptyState icon="○" title="No tasks match these filters" hint="Try clearing a filter or picking a different project." />
      ) : view === 'kanban' ? (
        <div className="kanban">
          {[
            { status: 'todo', label: 'To do' },
            { status: 'in-progress', label: 'In progress' },
            { status: 'done', label: 'Done' },
            { status: 'blocked', label: 'Blocked' },
          ].map((col) => {
            const colTasks = visible.filter((t) => t.status === col.status);
            return (
              <section className="kanban-col" key={col.status} aria-label={`${col.label} tasks`}>
                <div className="kanban-col__head">
                  <span>{col.label}</span>
                  <span className="badge bg-secondary">{colTasks.length}</span>
                </div>
                <div className="kanban-col__body">
                  {colTasks.length === 0 && <p className="text-muted small mb-0 p-1">No tasks here.</p>}
                  {colTasks.map((t) => (
                    <article className="kanban-card" key={t._id}>
                      <div className="kanban-card__title">{t.title}</div>
                      <div className="kanban-card__meta">
                        {t.projectId?.name || '—'} · {t.assignedTo?.name || 'Unassigned'} · due {formatDate(t.dueDate)}
                      </div>
                      {(t.dependsOn || []).length > 0 && (
                        <div className="kanban-card__meta">
                          Blocked by: {(t.dependsOn || []).map((d) => d.title).join(', ')}
                        </div>
                      )}
                      <label className="visually-hidden" htmlFor={`kanban-${t._id}`}>Move {t.title} to</label>
                      <select
                        id={`kanban-${t._id}`}
                        className="form-select form-select-sm mt-2"
                        value={t.status}
                        onChange={(e) => handleStatus(t, e.target.value)}
                      >
                        <option value="todo">To do</option>
                        <option value="in-progress">In progress</option>
                        <option value="done">Done</option>
                        <option value="blocked">Blocked</option>
                      </select>
                    </article>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="table-responsive">
          <table className="table align-middle">
            <thead><tr><th>Task</th><th>Project</th><th>Assigned to</th><th>Milestone</th><th>Due</th><th>Status</th><th /></tr></thead>
            <tbody>
              {visible.map((t) => (
                <tr key={t._id}>
                  <td>
                    {t.title}
                    {(t.dependsOn || []).length > 0 && (
                      <span className="text-muted small d-block">
                        Blocked by: {(t.dependsOn || []).map((d) => d.title).join(', ')}
                      </span>
                    )}
                  </td>
                  <td>{t.projectId?.name || '—'}</td>
                  <td>{t.assignedTo?.name || 'Unassigned'}</td>
                  <td>
                    <select
                      className="form-select form-select-sm"
                      value={t.milestoneId?._id || t.milestoneId || ''}
                      onChange={(e) => handleMilestone(t, e.target.value)}
                      aria-label={`Milestone for ${t.title}`}
                    >
                      <option value="">No milestone</option>
                      {milestones
                        .filter((m) => String(m.projectId?._id || m.projectId) === String(t.projectId?._id || t.projectId))
                        .map((m) => (
                          <option key={m._id} value={m._id}>{m.title}</option>
                        ))}
                    </select>
                  </td>
                  <td>{formatDate(t.dueDate)}</td>
                  <td><span className="badge bg-secondary">{t.status}</span></td>
                  <td className="text-end">
                    <button className="btn btn-sm btn-outline-primary"
                      onClick={() => handleStatus(t, NEXT_STATUS[t.status])}>
                      → {NEXT_STATUS[t.status]}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
