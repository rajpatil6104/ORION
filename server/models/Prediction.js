const mongoose = require('mongoose');

/**
 * Prediction — every prediction is SAVED, not just shown, so predicted vs
 * actual can be compared later (a strong viva chart). No routes exist for
 * this collection in Phase 1: predictions are created by the FORECAST
 * module in Phase 5. `actualOutcome` is filled in when the project closes.
 */
const predictionSchema = new mongoose.Schema(
  {
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true },
    date: { type: Date, default: Date.now },
    successProbability: { type: Number, min: 0, max: 100, required: true },
    riskLevel: { type: String, enum: ['low', 'medium', 'high'], required: true },
    predictedDays: { type: Number, min: 0, required: true },
    predictedDelayDays: { type: Number, default: 0 },
    modelUsed: { type: String, default: 'rule-based-baseline', trim: true },
    topFactors: { type: [String], default: [] },
    // Filled in later, for accuracy tracking, e.g. "on-time" / "delayed".
    actualOutcome: { type: String, default: null, trim: true },
  },
  { timestamps: true }
);

predictionSchema.index({ projectId: 1, date: -1 });

module.exports = mongoose.model('Prediction', predictionSchema);
