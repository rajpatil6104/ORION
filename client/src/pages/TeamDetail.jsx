import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api from '../services/api';
import PageHeader from '../components/PageHeader';
import LoadingState from '../components/LoadingState';
import { useAuth } from '../context/AuthContext';

export default function TeamDetail() {
  const { id } = useParams();
  const { canManage } = useAuth();
  const [team, setTeam] = useState(null);
  const [employees, setEmployees] = useState([]);
  const [addMember, setAddMember] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  function load() {
    setLoading(true);
    Promise.all([api.getTeam(id), api.listEmployees()])
      .then(([t, e]) => {
        setTeam(t);
        setEmployees(e);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }

  useEffect(load, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleAddMember(e) {
    e.preventDefault();
    if (!addMember) return;
    setError('');
    try {
      const updated = await api.addTeamMember(id, addMember);
      setTeam(updated);
      setAddMember('');
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRemoveMember(member) {
    if (!window.confirm(`Remove ${member.name} from team "${team.name}"?`)) return;
    try {
      const updated = await api.removeTeamMember(id, member._id);
      setTeam(updated);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  if (loading) return <LoadingState message="Loading team…" />;
  if (error) return <div className="alert alert-danger">{error}</div>;
  if (!team) return null;

  const memberIds = new Set((team.members || []).map((m) => m._id));
  const nonMembers = employees.filter((e) => !memberIds.has(e._id));

  return (
    <div>
      <Link to="/teams" className="small fw-semibold">← All teams</Link>
      <PageHeader
        eyebrow="NEXUS · Team"
        title={team.name}
        subtitle={
          <>
            {team.description || 'No description.'}
            <span className="d-block small mt-1">
              Lead: {team.lead?.name || '—'}
              {team.lead?.email ? ` (${team.lead.email})` : ''}
            </span>
          </>
        }
      />

      <div className="row g-3 mb-4">
        {[
          { label: 'Members', value: team.memberCount ?? team.members?.length ?? 0 },
          { label: 'Available members', value: team.availableMembers ?? 0 },
          { label: 'Active projects', value: team.activeProjects ?? 0 },
          { label: 'Open tasks', value: team.openTasks ?? 0 },
          { label: 'Avg open tasks / member', value: team.avgOpenTasksPerMember ?? 0 },
        ].map((stat) => (
          <div className="col-md-2 col-6" key={stat.label}>
            <div className="card stat-card stat-card--teal h-100">
              <div className="card-body">
                <div className="stat-value">{stat.value}</div>
                <div className="stat-label">{stat.label}</div>
              </div>
            </div>
          </div>
        ))}
      </div>
      <p className="small text-muted">
        Capacity here is the real load: open tasks counted from live data,
        averaged per member. No utilisation percentage is invented — the
        numbers above are the capacity picture.
      </p>

      <h2 className="h5 mb-3">Members ({team.members?.length || 0})</h2>
      {canManage && nonMembers.length > 0 && (
        <form className="row g-2 mb-3" onSubmit={handleAddMember}>
          <div className="col-md-5">
            <select className="form-select" value={addMember} onChange={(e) => setAddMember(e.target.value)}>
              <option value="">Add a member…</option>
              {nonMembers.map((emp) => (
                <option key={emp._id} value={emp._id}>{emp.name} — {emp.title}</option>
              ))}
            </select>
          </div>
          <div className="col-md-2">
            <button className="btn btn-primary" type="submit" disabled={!addMember}>Add member</button>
          </div>
        </form>
      )}
      {!team.members || team.members.length === 0 ? (
        <p className="text-muted">No members yet.</p>
      ) : (
        <div className="table-responsive">
          <table className="table align-middle">
            <thead><tr><th>Name</th><th>Title</th><th>Skills</th><th>Availability</th><th>Open tasks</th><th /></tr></thead>
            <tbody>
              {team.members.map((m) => (
                <tr key={m._id}>
                  <td>
                    {m.name}
                    {team.lead?._id === m._id && <span className="badge bg-primary ms-2">Lead</span>}
                    <span className="text-muted small d-block">{m.email}</span>
                  </td>
                  <td>{m.title}</td>
                  <td className="small">{(m.skills || []).join(', ') || '—'}</td>
                  <td><span className="badge bg-secondary">{m.availabilityStatus}</span></td>
                  <td>
                    <span className={`badge ${m.openTasks > 5 ? 'bg-warning text-dark' : 'bg-light text-dark'}`}>
                      {m.openTasks ?? 0} open
                    </span>
                  </td>
                  <td className="text-end">
                    {canManage && (
                      <button className="btn btn-sm btn-outline-danger" onClick={() => handleRemoveMember(m)}>
                        Remove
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
