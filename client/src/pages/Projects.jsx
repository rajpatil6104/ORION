import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../services/api';
import PageHeader from '../components/PageHeader';
import { useAuth } from '../context/AuthContext';

const STATUS_BADGE = {
  planned: 'bg-secondary',
  active: 'bg-primary',
  delayed: 'bg-danger',
  completed: 'bg-success',
  cancelled: 'bg-dark',
};

function formatDate(value) {
  return value ? new Date(value).toLocaleDateString() : '—';
}

export default function Projects() {
  const { canManage, user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const statusFilter = searchParams.get('status') || '';
  const [projects, setProjects] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [clients, setClients] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({
    name: '',
    description: '',
    status: 'planned',
    priority: 'medium',
    startDate: '',
    plannedEndDate: '',
    team: [],
    clientId: '',
  });

  function load() {
    setLoading(true);
    Promise.all([api.listProjects(statusFilter), api.listEmployees(), api.listClients()])
      .then(([p, e, c]) => {
        setProjects(p);
        setEmployees(e);
        setClients(c);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }

  useEffect(load, [statusFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  function openCreate() {
    setEditing(null);
    setForm({
      name: '',
      description: '',
      status: 'planned',
      priority: 'medium',
      startDate: '',
      plannedEndDate: '',
      team: [],
      clientId: '',
    });
    setShowForm(true);
  }

  function openEdit(p) {
    setEditing(p);
    setForm({
      name: p.name,
      description: p.description || '',
      status: p.status,
      priority: p.priority,
      startDate: p.startDate ? p.startDate.slice(0, 10) : '',
      plannedEndDate: p.plannedEndDate ? p.plannedEndDate.slice(0, 10) : '',
      team: (p.team || []).map((t) => t._id || t),
      clientId: p.clientId?._id || p.clientId || '',
    });
    setShowForm(true);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    try {
      const payload = { ...form, clientId: form.clientId || null };
      if (editing) await api.updateProject(editing._id, payload);
      else await api.createProject(payload);
      setShowForm(false);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDelete(p) {
    if (!window.confirm(`Delete project "${p.name}" and all its tasks and decisions?`)) return;
    try {
      await api.deleteProject(p._id);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="Manage"
        title="Projects"
        subtitle="Every project in the organisation, with status, progress and manager."
        actions={canManage ? (
          <button className="btn btn-primary" onClick={openCreate}>
            + New project
          </button>
        ) : null}
      />

      {error && <div className="alert alert-danger">{error}</div>}

      <div className="mb-3">
        <label className="form-label me-2" htmlFor="status-filter">Status</label>
        <select
          id="status-filter"
          className="form-select w-auto d-inline-block"
          value={statusFilter}
          onChange={(e) => setSearchParams(e.target.value ? { status: e.target.value } : {})}
        >
          <option value="">All</option>
          <option value="planned">Planned</option>
          <option value="active">Active</option>
          <option value="delayed">Delayed</option>
          <option value="completed">Completed</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>

      {showForm && (
        <div className="card mb-4">
          <div className="card-body">
            <h2 className="h5 card-title">{editing ? 'Edit project' : 'New project'}</h2>
            <form onSubmit={handleSubmit}>
              <div className="row g-3">
                <div className="col-md-6">
                  <label className="form-label" htmlFor="p-name">Name</label>
                  <input id="p-name" className="form-control" value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })} required />
                </div>
                <div className="col-md-3">
                  <label className="form-label" htmlFor="p-status">Status</label>
                  <select id="p-status" className="form-select" value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}>
                    {['planned', 'active', 'delayed', 'completed', 'cancelled'].map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div className="col-md-3">
                  <label className="form-label" htmlFor="p-priority">Priority</label>
                  <select id="p-priority" className="form-select" value={form.priority}
                    onChange={(e) => setForm({ ...form, priority: e.target.value })}>
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </select>
                </div>
                <div className="col-12">
                  <label className="form-label" htmlFor="p-desc">Description</label>
                  <textarea id="p-desc" className="form-control" rows={2} value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })} />
                </div>
                <div className="col-md-3">
                  <label className="form-label" htmlFor="p-start">Start date</label>
                  <input id="p-start" type="date" className="form-control" value={form.startDate}
                    onChange={(e) => setForm({ ...form, startDate: e.target.value })} required />
                </div>
                <div className="col-md-3">
                  <label className="form-label" htmlFor="p-end">Planned end date</label>
                  <input id="p-end" type="date" className="form-control" value={form.plannedEndDate}
                    onChange={(e) => setForm({ ...form, plannedEndDate: e.target.value })} required />
                </div>
                <div className="col-md-6">
                  <label className="form-label" htmlFor="p-client">Client (leave blank for an internal initiative)</label>
                  <select id="p-client" className="form-select" value={form.clientId}
                    onChange={(e) => setForm({ ...form, clientId: e.target.value })}>
                    <option value="">Internal — no client</option>
                    {clients.map((c) => (
                      <option key={c._id} value={c._id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div className="col-md-6">
                  <label className="form-label" htmlFor="p-team">Team (hold Ctrl/Cmd to pick several)</label>
                  <select id="p-team" className="form-select" multiple size={4}
                    value={form.team}
                    onChange={(e) => setForm({
                      ...form,
                      team: Array.from(e.target.selectedOptions).map((o) => o.value),
                    })}>
                    {employees.map((emp) => (
                      <option key={emp._id} value={emp._id}>{emp.name} — {emp.title}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="mt-3">
                <button className="btn btn-primary me-2" type="submit">
                  {editing ? 'Save changes' : 'Create project'}
                </button>
                <button className="btn btn-outline-secondary" type="button" onClick={() => setShowForm(false)}>
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {loading ? (
        <p className="text-muted">Loading projects…</p>
      ) : projects.length === 0 ? (
        <p className="text-muted">No projects yet — create the first one above.</p>
      ) : (
        <div className="table-responsive">
          <table className="table table-hover align-middle">
            <thead>
              <tr><th>Project</th><th>Client</th><th>Status</th><th>Progress</th><th>Dates</th><th>Manager</th><th /></tr>
            </thead>
            <tbody>
              {projects.map((p) => (
                <tr key={p._id}>
                  <td>
                    <Link to={`/projects/${p._id}`}>{p.name}</Link>
                    <span className="text-muted small d-block">{p.priority} priority</span>
                  </td>
                  <td className="small">
                    {p.clientId ? <Link to={`/clients/${p.clientId._id}`}>{p.clientId.name}</Link> : 'Internal'}
                  </td>
                  <td><span className={`badge ${STATUS_BADGE[p.status] || 'bg-secondary'}`}>{p.status}</span></td>
                  <td style={{ minWidth: 140 }}>
                    <div className="progress" role="progressbar" aria-valuenow={p.progress} aria-valuemin="0" aria-valuemax="100">
                      <div className="progress-bar" style={{ width: `${p.progress}%` }} />
                    </div>
                    <span className="small text-muted">{p.progress}%</span>
                  </td>
                  <td className="small">{formatDate(p.startDate)} → {formatDate(p.plannedEndDate)}</td>
                  <td className="small">{p.managerId?.name || '—'}</td>
                  <td className="text-end">
                    {canManage && (
                      <button className="btn btn-sm btn-outline-secondary me-2" onClick={() => openEdit(p)}>
                        Edit
                      </button>
                    )}
                    {user?.role === 'admin' && (
                      <button className="btn btn-sm btn-outline-danger" onClick={() => handleDelete(p)}>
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
    </div>
  );
}
