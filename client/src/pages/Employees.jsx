import { useEffect, useState } from 'react';
import api from '../services/api';
import PageHeader from '../components/PageHeader';
import { useAuth } from '../context/AuthContext';

export default function Employees() {
  const { canManage, user } = useAuth();
  const [employees, setEmployees] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({
    name: '',
    email: '',
    title: '',
    team: '',
    skills: '',
    availabilityStatus: 'available',
  });

  function load() {
    setLoading(true);
    api
      .listEmployees()
      .then(setEmployees)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }

  useEffect(load, []);

  function openCreate() {
    setEditing(null);
    setForm({ name: '', email: '', title: '', team: '', skills: '', availabilityStatus: 'available' });
    setShowForm(true);
  }

  function openEdit(emp) {
    setEditing(emp);
    setForm({
      name: emp.name,
      email: emp.email,
      title: emp.title,
      team: emp.team,
      skills: (emp.skills || []).join(', '),
      availabilityStatus: emp.availabilityStatus,
    });
    setShowForm(true);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    const payload = {
      ...form,
      skills: form.skills.split(',').map((s) => s.trim()).filter(Boolean),
    };
    try {
      if (editing) await api.updateEmployee(editing._id, payload);
      else await api.createEmployee(payload);
      setShowForm(false);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDelete(emp) {
    if (!window.confirm(`Delete employee "${emp.name}"?`)) return;
    try {
      await api.deleteEmployee(emp._id);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  // Group by team (the plan uses a team field on employees — no Teams collection).
  const byTeam = employees.reduce((acc, emp) => {
    (acc[emp.team] = acc[emp.team] || []).push(emp);
    return acc;
  }, {});

  return (
    <div>
      <PageHeader
        eyebrow="Manage"
        title="Employees"
        subtitle="People, teams and current workload — who is free and who is overloaded."
        actions={canManage ? (
          <button className="btn btn-primary" onClick={openCreate}>
            + New employee
          </button>
        ) : null}
      />
      {error && <div className="alert alert-danger">{error}</div>}

      {showForm && (
        <div className="card mb-4">
          <div className="card-body">
            <h2 className="h5 card-title">{editing ? 'Edit employee' : 'New employee'}</h2>
            <form onSubmit={handleSubmit}>
              <div className="row g-3">
                <div className="col-md-4">
                  <label className="form-label" htmlFor="e-name">Name</label>
                  <input id="e-name" className="form-control" value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })} required />
                </div>
                <div className="col-md-4">
                  <label className="form-label" htmlFor="e-email">Email</label>
                  <input id="e-email" type="email" className="form-control" value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })} required />
                </div>
                <div className="col-md-4">
                  <label className="form-label" htmlFor="e-title">Title</label>
                  <input id="e-title" className="form-control" value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })} required />
                </div>
                <div className="col-md-4">
                  <label className="form-label" htmlFor="e-team">Team</label>
                  <input id="e-team" className="form-control" value={form.team}
                    onChange={(e) => setForm({ ...form, team: e.target.value })} required />
                </div>
                <div className="col-md-4">
                  <label className="form-label" htmlFor="e-skills">Skills (comma separated)</label>
                  <input id="e-skills" className="form-control" value={form.skills}
                    onChange={(e) => setForm({ ...form, skills: e.target.value })} />
                </div>
                <div className="col-md-4">
                  <label className="form-label" htmlFor="e-avail">Availability</label>
                  <select id="e-avail" className="form-select" value={form.availabilityStatus}
                    onChange={(e) => setForm({ ...form, availabilityStatus: e.target.value })}>
                    <option value="available">Available</option>
                    <option value="busy">Busy</option>
                    <option value="on-leave">On leave</option>
                  </select>
                </div>
              </div>
              <div className="mt-3">
                <button className="btn btn-primary me-2" type="submit">
                  {editing ? 'Save changes' : 'Add employee'}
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
        <p className="text-muted">Loading employees…</p>
      ) : employees.length === 0 ? (
        <p className="text-muted">No employees yet.</p>
      ) : (
        Object.entries(byTeam).map(([team, members]) => (
          <div className="card mb-3" key={team}>
            <div className="card-header fw-bold">{team}</div>
            <div className="table-responsive">
              <table className="table mb-0 align-middle">
                <thead><tr><th>Name</th><th>Title</th><th>Skills</th><th>Availability</th><th>Open tasks</th><th /></tr></thead>
                <tbody>
                  {members.map((emp) => (
                    <tr key={emp._id}>
                      <td>{emp.name}<span className="text-muted small d-block">{emp.email}</span></td>
                      <td>{emp.title}</td>
                      <td className="small">{(emp.skills || []).join(', ') || '—'}</td>
                      <td><span className="badge bg-secondary">{emp.availabilityStatus}</span></td>
                      <td>
                        <span className={`badge ${emp.openTasks > 5 ? 'bg-warning text-dark' : 'bg-light text-dark'}`}>
                          {emp.openTasks} open
                        </span>
                      </td>
                      <td className="text-end">
                        {canManage && (
                          <button className="btn btn-sm btn-outline-secondary me-2" onClick={() => openEdit(emp)}>
                            Edit
                          </button>
                        )}
                        {user?.role === 'admin' && (
                          <button className="btn btn-sm btn-outline-danger" onClick={() => handleDelete(emp)}>
                            Delete
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))
      )}
    </div>
  );
}
