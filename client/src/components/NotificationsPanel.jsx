import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../services/api';

// Notifications computed ONLY from real, live data — no stored/read state,
// no invented alerts:
//  - overdue tasks (due date past, not done)
//  - at-risk projects (delayed, from the dashboard summary)
//  - milestones due within 14 days (not completed)
//  - decisions still waiting for an outcome
// The count is recomputed every time the panel opens. History is not
// persisted, so there is no "mark as read" — that would be fake state.
function daysUntil(date) {
  return Math.ceil((new Date(date) - Date.now()) / (1000 * 60 * 60 * 24));
}

export default function NotificationsPanel({ open, onClose, onCount }) {
  const navigate = useNavigate();
  const [items, setItems] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    Promise.allSettled([
      api.listTasks(),
      api.dashboardSummary(),
      api.listMilestones(),
      api.listDecisions({ outcome: 'pending' }),
    ])
      .then(([tasksRes, summaryRes, milestonesRes, decisionsRes]) => {
        const found = [];
        if (tasksRes.status === 'fulfilled') {
          (tasksRes.value || [])
            .filter((t) => t.dueDate && t.status !== 'done' && new Date(t.dueDate) < new Date())
            .forEach((t) =>
              found.push({
                id: `task-${t._id}`,
                kind: 'danger',
                title: `Overdue task: ${t.title}`,
                meta: `${t.projectId?.name || 'No project'} · due ${new Date(t.dueDate).toLocaleDateString()}`,
                to: '/tasks',
              })
            );
        }
        if (summaryRes.status === 'fulfilled') {
          (summaryRes.value.atRiskProjects || []).forEach((p) =>
            found.push({
              id: `project-${p._id}`,
              kind: 'danger',
              title: `At-risk project: ${p.name}`,
              meta: `${p.status} · ${p.progress}% complete · due ${p.plannedEndDate ? new Date(p.plannedEndDate).toLocaleDateString() : '—'}`,
              to: `/projects/${p._id}`,
            })
          );
        }
        if (milestonesRes.status === 'fulfilled') {
          (milestonesRes.value || [])
            .filter((m) => m.status !== 'completed' && m.targetDate && daysUntil(m.targetDate) >= 0 && daysUntil(m.targetDate) <= 14)
            .forEach((m) =>
              found.push({
                id: `milestone-${m._id}`,
                kind: 'warning',
                title: `Milestone due soon: ${m.title}`,
                meta: daysUntil(m.targetDate) === 0 ? 'Due today' : `Due in ${daysUntil(m.targetDate)} day(s)`,
                to: '/milestones',
              })
            );
        }
        if (decisionsRes.status === 'fulfilled') {
          (decisionsRes.value || []).forEach((d) =>
            found.push({
              id: `decision-${d._id}`,
              kind: 'info',
              title: `Decision needs an outcome: ${d.title}`,
              meta: `${d.projectId?.name || '—'} · ${d.category}`,
              to: `/continuum/${d._id}`,
            })
          );
        }
        setItems(found);
        onCount?.(found.length);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  return (
    <div className="notif-panel" role="dialog" aria-label="Notifications">
      <div className="notif-panel__head">
        <span>Notifications {items ? `(${items.length})` : ''}</span>
        <button className="btn btn-sm btn-link p-0" onClick={onClose}>Close</button>
      </div>
      <div className="notif-panel__list">
        {loading && <p className="text-muted p-3 mb-0">Checking for overdue work…</p>}
        {error && <p className="alert alert-danger m-3 mb-0">{error}</p>}
        {!loading && items && items.length === 0 && (
          <p className="text-muted p-3 mb-0">Nothing needs attention right now.</p>
        )}
        {(items || []).map((item) => (
          <button
            key={item.id}
            type="button"
            className="notif-item"
            onClick={() => {
              onClose();
              navigate(item.to);
            }}
          >
            <span className={`notif-item__dot ${item.kind === 'warning' ? 'notif-item__dot--warning' : item.kind === 'info' ? 'notif-item__dot--info' : ''}`} aria-hidden="true" />
            <span>
              <span className="notif-item__title d-block">{item.title}</span>
              <span className="notif-item__meta d-block">{item.meta}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="search-modal__foot">
        Computed live from tasks, projects, milestones and decisions — nothing is stored.
      </div>
    </div>
  );
}
