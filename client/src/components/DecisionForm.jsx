import { useState } from 'react';
import api from '../services/api';

export const DECISION_CATEGORIES = ['resource', 'scope', 'timeline', 'technology', 'team', 'other'];

// Decision create form (Phase 3 — deferred from Phase 2). Reason and
// category are required: a decision without a reason is just a note.
// Alternatives are typed comma-separated; approver is optional.
export default function DecisionForm({ projects, users, defaultProjectId, onCreated }) {
  const [form, setForm] = useState({
    title: '',
    projectId: defaultProjectId || '',
    category: 'resource',
    reason: '',
    description: '',
    alternatives: '',
    approvedBy: '',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const payload = {
        title: form.title,
        projectId: form.projectId,
        category: form.category,
        reason: form.reason,
        description: form.description,
        alternativesConsidered: form.alternatives.split(',').map((a) => a.trim()).filter(Boolean),
        approvedBy: form.approvedBy || null,
      };
      const created = await api.createDecision(payload);
      setForm({
        title: '',
        projectId: defaultProjectId || '',
        category: 'resource',
        reason: '',
        description: '',
        alternatives: '',
        approvedBy: '',
      });
      if (onCreated) onCreated(created);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="card card-body mb-4" onSubmit={handleSubmit}>
      <h2 className="h5">Record a decision</h2>
      {error && <div className="alert alert-danger">{error}</div>}
      <div className="row g-2">
        <div className="col-md-6">
          <label className="form-label">Title *</label>
          <input className="form-control" value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })} required />
        </div>
        <div className="col-md-3">
          <label className="form-label">Project *</label>
          <select className="form-select" value={form.projectId}
            onChange={(e) => setForm({ ...form, projectId: e.target.value })} required>
            <option value="">Choose a project…</option>
            {projects.map((p) => (
              <option key={p._id} value={p._id}>{p.name}</option>
            ))}
          </select>
        </div>
        <div className="col-md-3">
          <label className="form-label">Category *</label>
          <select className="form-select" value={form.category}
            onChange={(e) => setForm({ ...form, category: e.target.value })}>
            {DECISION_CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
        <div className="col-12">
          <label className="form-label">Reason * — why was this decided?</label>
          <textarea className="form-control" rows="2" value={form.reason}
            onChange={(e) => setForm({ ...form, reason: e.target.value })} required />
        </div>
        <div className="col-12">
          <label className="form-label">Description</label>
          <textarea className="form-control" rows="2" value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </div>
        <div className="col-md-6">
          <label className="form-label">Alternatives considered (comma-separated)</label>
          <input className="form-control" value={form.alternatives}
            onChange={(e) => setForm({ ...form, alternatives: e.target.value })}
            placeholder="Extend the deadline, Cut scope" />
        </div>
        <div className="col-md-6">
          <label className="form-label">Approved by</label>
          <select className="form-select" value={form.approvedBy}
            onChange={(e) => setForm({ ...form, approvedBy: e.target.value })}>
            <option value="">No approver yet</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>{u.name} ({u.role})</option>
            ))}
          </select>
        </div>
      </div>
      <div className="mt-3">
        <button className="btn btn-primary" type="submit" disabled={saving}>
          {saving ? 'Saving…' : 'Save decision to Memory'}
        </button>
      </div>
    </form>
  );
}
