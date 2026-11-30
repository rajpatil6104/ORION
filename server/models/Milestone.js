const mongoose = require('mongoose');

// Milestone (PDF 01 NX-007, PDF 02 §6 "milestones": project_id, name,
// due_date, status, progress). "overdue" is NOT stored — it is derived:
// a milestone whose targetDate has passed and which is not completed.
// See effectiveStatus() below and the tracker endpoint in routes/milestones.js.
const milestoneSchema = new mongoose.Schema(
  {
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true },
    title: { type: String, required: [true, 'Milestone title is required'], trim: true },
    description: { type: String, default: '', trim: true },
    targetDate: { type: Date, required: [true, 'Target date is required'] },
    status: {
      type: String,
      enum: ['planned', 'in-progress', 'completed'],
      default: 'planned',
    },
    // Owner of the milestone (an employee), if one is assigned.
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null },
    // Display order inside the project (1, 2, 3…). Defaults to the end.
    order: { type: Number, min: 0, default: 0 },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

milestoneSchema.index({ projectId: 1, order: 1, targetDate: 1 });

// Stamp completedAt automatically when a milestone is marked completed
// (mirrors the Task model's completedAt behaviour).
milestoneSchema.pre('save', function setCompletedAt(next) {
  if (this.isModified('status')) {
    this.completedAt = this.status === 'completed' ? new Date() : null;
  }
  next();
});

/**
 * Effective status: 'overdue' when the target date is past and the
 * milestone is not completed; otherwise the stored status.
 */
function effectiveStatus(milestone) {
  if (milestone.status === 'completed') return 'completed';
  if (milestone.targetDate && new Date(milestone.targetDate) < new Date()) return 'overdue';
  return milestone.status;
}

module.exports = mongoose.model('Milestone', milestoneSchema);
module.exports.effectiveStatus = effectiveStatus;
