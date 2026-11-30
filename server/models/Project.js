const mongoose = require('mongoose');

const projectSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Project name is required'], trim: true },
    description: { type: String, default: '', trim: true },
    managerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    // Client this project is for (PDF 01 NX-004). Null = an explicitly
    // internal initiative with no external client.
    clientId: { type: mongoose.Schema.Types.ObjectId, ref: 'Client', default: null },
    team: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Employee' }],
    status: {
      type: String,
      enum: ['planned', 'active', 'delayed', 'completed', 'cancelled'],
      default: 'planned',
    },
    priority: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
    startDate: { type: Date, required: [true, 'Start date is required'] },
    plannedEndDate: { type: Date, required: [true, 'Planned end date is required'] },
    actualEndDate: { type: Date, default: null },
    // Progress % — recomputed from tasks (done / total) whenever a task changes.
    progress: { type: Number, min: 0, max: 100, default: 0 },
    scopeChanges: { type: Number, min: 0, default: 0 },
    // Delay reason lives here AND on Decisions — INSIGHT aggregates both.
    delayReason: {
      type: String,
      enum: ['resource', 'scope', 'availability', 'other'],
      default: null,
    },
  },
  { timestamps: true }
);

projectSchema.index({ managerId: 1, status: 1 });

module.exports = mongoose.model('Project', projectSchema);
