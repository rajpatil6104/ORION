const Prediction = require('../models/Prediction');

/**
 * actualOutcome — the "actual" half of predicted-vs-actual (P0 fix:
 * `actualOutcome` was never written anywhere, so /predict/accuracy
 * always reported zero labelled outcomes).
 *
 * Rules (from the data, no invented semantics):
 *   'delayed'  — project status is 'delayed', OR it finished
 *                 (actualEndDate) after its planned end date;
 *   'on-time'  — project status is 'completed' and it finished on or
 *                 before its planned end date;
 *   null       — anything else (active / planned / cancelled, or a
 *                 completed project with no actual end date recorded).
 * These are the exact strings the ml-service accuracy check expects
 * ("delayed" vs anything else).
 */
function actualOutcomeFor(project) {
  if (!project) return null;
  if (project.status === 'delayed') return 'delayed';
  if (project.status !== 'completed') return null;
  if (project.actualEndDate && project.plannedEndDate) {
    return new Date(project.actualEndDate) > new Date(project.plannedEndDate)
      ? 'delayed'
      : 'on-time';
  }
  return null;
}

/**
 * backfillActualOutcome — when a project finishes, stamp the outcome
 * onto every saved prediction for it that does not have one yet.
 * Returns the outcome written (or null when there is nothing to write).
 */
async function backfillActualOutcome(project) {
  const outcome = actualOutcomeFor(project);
  if (!outcome) return null;
  await Prediction.updateMany(
    { projectId: project._id, actualOutcome: null },
    { $set: { actualOutcome: outcome } }
  );
  return outcome;
}

module.exports = { actualOutcomeFor, backfillActualOutcome };
