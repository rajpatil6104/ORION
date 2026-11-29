const mongoose = require('mongoose');

/**
 * Decision — the CONTINUUM (Memory) record. This is what makes ORION
 * different from a normal project tracker: every decision keeps its reason,
 * approver and outcome.
 *
 * Modelling rule from the plan: a decision's original `reason` must never be
 * edited into meaninglessness. Only `outcome` and `outcomeNotes` are updated
 * later (the decisions route enforces this by whitelisting updatable fields).
 */
const decisionSchema = new mongoose.Schema(
  {
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true },
    title: { type: String, required: [true, 'Decision title is required'], trim: true },
    description: { type: String, default: '', trim: true },
    reason: { type: String, required: [true, 'Reason is required — a decision without a reason is just a note'] },
    alternativesConsidered: { type: [String], default: [] },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    date: { type: Date, default: Date.now },
    category: {
      type: String,
      enum: ['resource', 'scope', 'timeline', 'technology', 'team', 'other'],
      required: true,
    },
    outcome: {
      type: String,
      enum: ['worked', 'partly', 'failed', 'pending'],
      default: 'pending',
    },
    outcomeNotes: { type: String, default: '', trim: true },
    linkedTaskIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Task' }],
  },
  { timestamps: true }
);

decisionSchema.index({ projectId: 1, category: 1 });
decisionSchema.index({ outcome: 1 });
// Keyword search index for CONTINUUM (Phase 3): title / description / reason.
decisionSchema.index({ title: 'text', description: 'text', reason: 'text' });

module.exports = mongoose.model('Decision', decisionSchema);
