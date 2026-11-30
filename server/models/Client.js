const mongoose = require('mongoose');

// Client (PDF 01 NX-002/003, PDF 02 §6 "clients": name, contact details,
// SLA metadata). Single-tenant MongoDB build, so there is no
// organization_id — see the Supabase rebuild for the multi-org version.
const clientSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Client name is required'], trim: true },
    industry: { type: String, default: '', trim: true },
    contactName: { type: String, default: '', trim: true },
    contactEmail: {
      type: String,
      default: '',
      lowercase: true,
      trim: true,
      match: [/^$|^\S+@\S+\.\S+$/, 'Please provide a valid email address'],
    },
    contactPhone: { type: String, default: '', trim: true },
    address: { type: String, default: '', trim: true },
    // PDF 03 §5.5 lists Active / Prospect / Inactive as the client statuses.
    status: {
      type: String,
      enum: ['active', 'prospect', 'inactive'],
      default: 'active',
    },
    // SLA context for the engagement (NX-003) — free text, e.g.
    // "99.5% uptime, response within 4 business hours".
    slaNotes: { type: String, default: '', trim: true },
    notes: { type: String, default: '', trim: true },
  },
  { timestamps: true }
);

clientSchema.index({ name: 1 });
clientSchema.index({ status: 1 });

module.exports = mongoose.model('Client', clientSchema);
