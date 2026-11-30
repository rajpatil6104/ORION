import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import PageHeader from '../components/PageHeader';
import LoadingState from '../components/LoadingState';
import EmptyState from '../components/EmptyState';
import { useAuth } from '../context/AuthContext';

const STATUS_BADGE = {
  active: 'bg-success',
  prospect: 'bg-info',
  inactive: 'bg-secondary',
};

const EMPTY_FORM = {
  name: '',
  industry: '',
  contactName: '',
  contactEmail: '',
  contactPhone: '',
  address: '',
  status: 'active',
  slaNotes: '',
  notes: '',
};

export default function Clients() {
  const { canManage, user } = useAuth();
  const [clients, setClients] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);

  function load() {
    setLoading(true);
    api
      .listClients({
        ...(search ? { q: search } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
      })
      .then(setClients)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }

  useEffect(load, [search, statusFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
  }

  function openEdit(client) {
    setEditing(client);
    setForm({
      name: client.name,
      industry: client.industry || '',
      contactName: client.contactName || '',
      contactEmail: client.contactEmail || '',
      contactPhone: client.contactPhone || '',
      address: client.address || '',
      status: client.status,
      slaNotes: client.slaNotes || '',
      notes: client.notes || '',
    });
    setShowForm(true);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    try {
      if (editing) await api.updateClient(editing._id, form);
      else await api.createClient(form);
      setShowForm(false);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDelete(client) {
    if (!window.confirm(`Delete client "${client.name}"? Linked projects block this — re-point them first.`)) return;
    try {
      await api.deleteClient(client._id);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="NEXUS"
        title="Clients"
        subtitle="Client portfolio — who we work for, with live project and task counts from real data."
        actions={canManage ? (
          <button className="btn btn-primary" onClick={openCreate}>
            + New client
          </button>
        ) : null}
      />
      {error && <div className="alert alert-danger">{error}</div>}

      <div className="row g-2 mb-3">
        <div className="col-md-5">
          <input
            className="form-control"
            placeholder="Search by name, industry or contact…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="col-md-3">
          <select className="form-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="prospect">Prospect</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>
      </div>

      {showForm && (
        <div className="card mb-4">
          <div className="card-body">
            <h2 className="h5 card-title">{editing ? 'Edit client' : 'New client'}</h2>
            <form onSubmit={handleSubmit}>
              <div className="row g-3">
                <div className="col-md-6">
                  <label className="form-label" htmlFor="c-name">Client name</label>
                  <input id="c-name" className="form-control" value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })} required />
                </div>
                <div className="col-md-3">
                  <label className="form-label" htmlFor="c-industry">Industry</label>
                  <input id="c-industry" className="form-control" value={form.industry}
                    onChange={(e) => setForm({ ...form, industry: e.target.value })} />
                </div>
                <div className="col-md-3">
                  <label className="form-label" htmlFor="c-status">Status</label>
                  <select id="c-status" className="form-select" value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}>
                    <option value="active">Active</option>
                    <option value="prospect">Prospect</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
                <div className="col-md-4">
                  <label className="form-label" htmlFor="c-contact">Contact person</label>
                  <input id="c-contact" className="form-control" value={form.contactName}
                    onChange={(e) => setForm({ ...form, contactName: e.target.value })} />
                </div>
                <div className="col-md-4">
                  <label className="form-label" htmlFor="c-email">Contact email</label>
                  <input id="c-email" type="email" className="form-control" value={form.contactEmail}
                    onChange={(e) => setForm({ ...form, contactEmail: e.target.value })} />
                </div>
                <div className="col-md-4">
                  <label className="form-label" htmlFor="c-phone">Contact phone</label>
                  <input id="c-phone" className="form-control" value={form.contactPhone}
                    onChange={(e) => setForm({ ...form, contactPhone: e.target.value })} />
                </div>
                <div className="col-md-6">
                  <label className="form-label" htmlFor="c-address">Address</label>
                  <input id="c-address" className="form-control" value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })} />
                </div>
                <div className="col-md-6">
                  <label className="form-label" htmlFor="c-sla">SLA notes</label>
                  <input id="c-sla" className="form-control" placeholder="e.g. 99.5% uptime, 4-hour response"
                    value={form.slaNotes}
                    onChange={(e) => setForm({ ...form, slaNotes: e.target.value })} />
                </div>
                <div className="col-12">
                  <label className="form-label" htmlFor="c-notes">Notes</label>
                  <textarea id="c-notes" className="form-control" rows={2} value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })} />
                </div>
              </div>
              <div className="mt-3">
                <button className="btn btn-primary me-2" type="submit">
                  {editing ? 'Save changes' : 'Add client'}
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
        <LoadingState message="Loading clients…" />
      ) : clients.length === 0 ? (
        <EmptyState icon="◍" title="No clients match" hint="Try clearing the search or add the first client." />
      ) : (
        <div className="table-responsive">
          <table className="table table-hover align-middle">
            <thead>
              <tr><th>Client</th><th>Contact</th><th>Status</th><th>Projects</th><th>Active</th><th>Tasks</th><th /></tr>
            </thead>
            <tbody>
              {clients.map((c) => (
                <tr key={c._id}>
                  <td>
                    <Link to={`/clients/${c._id}`}>{c.name}</Link>
                    <span className="text-muted small d-block">{c.industry || '—'}</span>
                  </td>
                  <td className="small">
                    {c.contactName || '—'}
                    {c.contactEmail && <span className="text-muted d-block">{c.contactEmail}</span>}
                  </td>
                  <td><span className={`badge ${STATUS_BADGE[c.status] || 'bg-secondary'}`}>{c.status}</span></td>
                  <td>{c.projectCount ?? 0}</td>
                  <td>{c.activeProjects ?? 0}</td>
                  <td>{c.totalTasks ?? 0}</td>
                  <td className="text-end">
                    {canManage && (
                      <button className="btn btn-sm btn-outline-secondary me-2" onClick={() => openEdit(c)}>
                        Edit
                      </button>
                    )}
                    {user?.role === 'admin' && (
                      <button className="btn btn-sm btn-outline-danger" onClick={() => handleDelete(c)}>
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
