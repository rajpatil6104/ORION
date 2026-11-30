import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import PageHeader from '../components/PageHeader';
import LoadingState from '../components/LoadingState';
import EmptyState from '../components/EmptyState';
import { useAuth } from '../context/AuthContext';

const EMPTY_FORM = { name: '', description: '', lead: '', members: [] };

export default function Teams() {
  const { canManage, user } = useAuth();
  const [teams, setTeams] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);

  function load() {
    setLoading(true);
    Promise.all([api.listTeams(), api.listEmployees()])
      .then(([t, e]) => {
        setTeams(t);
        setEmployees(e);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }

  useEffect(load, []);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
  }

  function openEdit(team) {
    setEditing(team);
    setForm({
      name: team.name,
      description: team.description || '',
      lead: team.lead?._id || team.lead || '',
      members: (team.members || []).map((m) => m._id || m),
    });
    setShowForm(true);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    const payload = { ...form, lead: form.lead || null };
    try {
      if (editing) await api.updateTeam(editing._id, payload);
      else await api.createTeam(payload);
      setShowForm(false);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDelete(team) {
    if (!window.confirm(`Delete team "${team.name}"? Members keep their employee records.`)) return;
    try {
      await api.deleteTeam(team._id);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="NEXUS"
        title="Teams"
        subtitle="Team records with members and real workload — open tasks counted from live data, not estimates."
        actions={canManage ? (
          <button className="btn btn-primary" onClick={openCreate}>
            + New team
          </button>
        ) : null}
      />
      {error && <div className="alert alert-danger">{error}</div>}

      {showForm && (
        <div className="card mb-4">
          <div className="card-body">
            <h2 className="h5 card-title">{editing ? 'Edit team' : 'New team'}</h2>
            <form onSubmit={handleSubmit}>
              <div className="row g-3">
                <div className="col-md-4">
                  <label className="form-label" htmlFor="t-name">Team name</label>
                  <input id="t-name" className="form-control" value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })} required />
                </div>
                <div className="col-md-4">
                  <label className="form-label" htmlFor="t-lead">Team lead</label>
                  <select id="t-lead" className="form-select" value={form.lead}
                    onChange={(e) => setForm({ ...form, lead: e.target.value })}>
                    <option value="">No lead</option>
                    {employees.map((emp) => (
                      <option key={emp._id} value={emp._id}>{emp.name} — {emp.title}</option>
                    ))}
                  </select>
                </div>
                <div className="col-md-4">
                  <label className="form-label" htmlFor="t-members">Members (hold Ctrl/Cmd to pick several)</label>
                  <select id="t-members" className="form-select" multiple size={4}
                    value={form.members}
                    onChange={(e) => setForm({
                      ...form,
                      members: Array.from(e.target.selectedOptions).map((o) => o.value),
                    })}>
                    {employees.map((emp) => (
                      <option key={emp._id} value={emp._id}>{emp.name} — {emp.title}</option>
                    ))}
                  </select>
                </div>
                <div className="col-12">
                  <label className="form-label" htmlFor="t-desc">Description</label>
                  <textarea id="t-desc" className="form-control" rows={2} value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })} />
                </div>
              </div>
              <div className="mt-3">
                <button className="btn btn-primary me-2" type="submit">
                  {editing ? 'Save changes' : 'Create team'}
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
        <LoadingState message="Loading teams…" />
      ) : teams.length === 0 ? (
        <EmptyState icon="◍" title="No teams yet" hint="Create the first team above." />
      ) : (
        <div className="row g-3">
          {teams.map((team) => (
            <div className="col-md-6" key={team._id}>
              <div className="card h-100">
                <div className="card-body">
                  <h2 className="h5 card-title">
                    <Link to={`/teams/${team._id}`}>{team.name}</Link>
                  </h2>
                  <p className="text-muted small">{team.description || 'No description.'}</p>
                  <p className="mb-1 small">
                    Lead: <strong>{team.lead?.name || '—'}</strong>
                  </p>
                  <p className="mb-2 small text-muted">
                    {team.memberCount ?? team.members?.length ?? 0} members ·{' '}
                    {team.activeProjects ?? 0} active projects ·{' '}
                    {team.openTasks ?? 0} open tasks ·{' '}
                    {team.availableMembers ?? 0} available
                  </p>
                  <p className="mb-0 small">
                    {(team.members || []).map((m) => m.name).join(', ') || 'No members yet.'}
                  </p>
                  <div className="mt-3 d-flex gap-2">
                    <Link className="btn btn-sm btn-outline-primary" to={`/teams/${team._id}`}>
                      View team
                    </Link>
                    {canManage && (
                      <button className="btn btn-sm btn-outline-secondary" onClick={() => openEdit(team)}>
                        Edit
                      </button>
                    )}
                    {user?.role === 'admin' && (
                      <button className="btn btn-sm btn-outline-danger" onClick={() => handleDelete(team)}>
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
