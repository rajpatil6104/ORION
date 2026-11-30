const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const { predict, analyse } = require('../services/pythonService');
const fallback = require('../services/nodeFallback');
const { askLLM, llmConfigured } = require('../services/llmService');
const Project = require('../models/Project');
const Task = require('../models/Task');
const Decision = require('../models/Decision');
const Prediction = require('../models/Prediction');

const router = express.Router();

// All Decision Studio routes need a signed-in user.
router.use(protect);

function isObjectId(id) {
  return /^[a-f0-9]{24}$/i.test(id);
}

// Fallback policy (2026-11-30, live failure) — see routes/insight.js:
// the Python ml-service is PRIMARY; on ANY failure the same prediction
// is computed in Node (rule-based baseline, source: 'node-fallback').
async function predictOrFallback(projectId, overrides) {
  try {
    return await predict(`/predict/project/${projectId}`, { overrides });
  } catch (err) {
    console.error(`Studio fallback for /predict/project/${projectId}: Python service failed (${err.status || err.message}) — serving Node fallback`);
    return fallback.predictProject(projectId, overrides);
  }
}

/**
 * buildContext — the plan's context builder (section 7): the project's
 * data + its FORECAST result + the relevant INSIGHT summary + similar
 * past decisions from CONTINUUM. Everything the recommendation cites
 * comes from here, so a generic answer with no project data in it
 * cannot pass as a recommendation.
 */
async function buildContext(projectId) {
  const project = await Project.findById(projectId).populate('managerId', 'name');
  if (!project) return null;
  const [tasks, decisions, latestPrediction] = await Promise.all([
    Task.find({ projectId }).sort({ dueDate: 1 }),
    Decision.find({ projectId }).sort({ date: -1 }),
    Prediction.findOne({ projectId }).sort({ date: -1 }),
  ]);
  let forecast = latestPrediction
    ? {
        successProbability: latestPrediction.successProbability,
        riskLevel: latestPrediction.riskLevel,
        predictedDays: latestPrediction.predictedDays,
        predictedDelayDays: latestPrediction.predictedDelayDays,
        modelUsed: latestPrediction.modelUsed,
        topFactors: latestPrediction.topFactors,
      }
    : null;
  if (!forecast) {
    // No saved prediction yet — run one (and save it, like FORECAST does).
    const result = await predictOrFallback(projectId, {});
    const saved = await Prediction.create({
      projectId: project._id,
      successProbability: result.successProbability,
      riskLevel: result.riskLevel,
      predictedDays: result.predictedDays,
      predictedDelayDays: result.predictedDelayDays,
      modelUsed: result.modelUsed,
      topFactors: result.topFactors || [],
    });
    forecast = { ...result, predictionId: saved._id };
  }

  let insight = null;
  try {
    insight = await analyse(`/analyse/project/${projectId}`);
  } catch (_) {
    insight = null; // INSIGHT down — the recommendation still works from FORECAST + Memory.
  }

  // Similar past decisions: same category as this project's decisions,
  // from other projects, most recent first (normal retrieval, not GraphRAG).
  const categories = [...new Set(decisions.map((d) => d.category))];
  let similar = [];
  if (categories.length) {
    similar = await Decision.find({
      projectId: { $ne: project._id },
      category: { $in: categories },
    })
      .sort({ date: -1 })
      .limit(3)
      .populate('projectId', 'name');
  }
  if (!similar.length) {
    similar = await Decision.find({ projectId: { $ne: project._id } })
      .sort({ date: -1 })
      .limit(3)
      .populate('projectId', 'name');
  }

  return { project, tasks, decisions, forecast, insight, similar };
}

function contextText(ctx, question) {
  const { project, tasks, forecast, insight, similar } = ctx;
  const lines = [
    `Project: ${project.name} (status: ${project.status}, priority: ${project.priority}, progress: ${project.progress}%, scope changes: ${project.scopeChanges})`,
    `Tasks: ${tasks.length} total, ${tasks.filter((t) => t.status === 'done').length} done, ${tasks.filter((t) => t.status === 'blocked').length} blocked.`,
    `FORECAST: ${forecast.successProbability}% success probability, ${forecast.riskLevel} risk, ${forecast.predictedDays} predicted days, ${forecast.predictedDelayDays} predicted delay days (model: ${forecast.modelUsed}).`,
    `Top factors: ${(forecast.topFactors || []).join(' | ')}`,
  ];
  if (insight?.insight) lines.push(`INSIGHT: ${insight.insight}`);
  if (similar.length) {
    lines.push('Similar past decisions:');
    similar.forEach((d) => lines.push(
      `- "${d.title}" (${d.category}, project: ${d.projectId?.name || 'unknown'}): ${d.reason} — outcome: ${d.outcome}.`
    ));
  } else {
    lines.push('Similar past decisions: none recorded yet.');
  }
  return lines.join('\n');
}

/**
 * templatedRecommendation — the safety net (plan section 7): if the LLM
 * API is down or no key is set, Decision Studio falls back to a
 * recommendation built from the FORECAST factors and similar past
 * decisions. It always cites a real number and a real past decision.
 */
async function templatedRecommendation(ctx) {
  const { project, forecast, similar } = ctx;
  const factors = forecast.topFactors || [];
  const overloaded = factors.some((f) => /overload|heavy load/i.test(f));
  const scope = factors.some((f) => /scope/i.test(f));
  const behind = factors.some((f) => /behind schedule/i.test(f));

  let action;
  if (overloaded) {
    action = 'Add 1–2 developers to the most blocked work and do not take on new scope until the open-task load drops below 5 per person.';
  } else if (scope) {
    action = 'Freeze scope changes for this project until it is back on schedule, and move any new request to a follow-up release.';
  } else if (behind) {
    action = 'Re-plan the remaining work: move the lowest-priority tasks after the deadline, or extend the deadline by the predicted delay.';
  } else {
    action = 'Clear the blocked tasks first — unblock them this week — then re-run FORECAST to see whether the risk has dropped.';
  }

  // Data-backed expected improvement: simulate +2 developers and report
  // what the same prediction model says.
  let improvement = '';
  try {
    const simulated = await predictOrFallback(String(project._id), { teamSizeDelta: 2 });
    const daysSaved = forecast.predictedDays - simulated.predictedDays;
    improvement = daysSaved > 0
      ? `Adding 2 developers moves the simulated completion from ${forecast.predictedDays} to ${simulated.predictedDays} days — ${daysSaved} day(s) sooner — and success probability from ${forecast.successProbability}% to ${simulated.successProbability}%.`
      : `Adding 2 developers does not shorten this project in the simulation (still ${simulated.predictedDays} days), so the delay is driven by something other than team size — check scope and blocked tasks instead.`;
  } catch (_) {
    improvement = `FORECAST currently predicts ${forecast.predictedDays} days at ${forecast.successProbability}% success; re-run the simulator after fixing the top factor to measure the improvement.`;
  }

  const past = similar[0];
  const whyParts = [
    `FORECAST gives this project ${forecast.successProbability}% success probability (${forecast.riskLevel} risk), ${forecast.predictedDays} predicted days and ${forecast.predictedDelayDays} predicted delay days.`,
  ];
  if (factors.length) whyParts.push(`Top factors: ${factors[0]}`);
  if (past) {
    whyParts.push(
      `A similar past decision was "${past.title}" (${past.projectId?.name || 'another project'}): ${past.reason} — outcome: ${past.outcome}.`
    );
  }
  return {
    action,
    why: whyParts.join(' '),
    expectedImprovement: improvement,
    riskIfIgnored: forecast.riskLevel === 'high'
      ? `If ignored, the project is likely to miss its deadline by about ${forecast.predictedDelayDays} day(s) — FORECAST puts success at only ${forecast.successProbability}%.`
      : `If ignored, the delay risk stays at ${forecast.riskLevel} and the predicted completion stays at ${forecast.predictedDays} days.`,
  };
}

/**
 * llmCitesData — citation gate (strengthened, CONTINUUM upgrade).
 * The old gate only checked that `why` contained *any* digit. Now the
 * cited number must actually appear in the supplied context: we collect
 * every number in the context text (FORECAST probability/days, task
 * counts) and require at least one number in `why` to be one of them.
 * The cited past decision must still be named by its title.
 */
function llmCitesData(rec, ctx, context) {
  if (!rec || !rec.why) return false;
  const contextNumbers = new Set((context.match(/\d+(?:\.\d+)?/g) || []).map(String));
  const whyNumbers = rec.why.match(/\d+(?:\.\d+)?/g) || [];
  const hasRealNumber = whyNumbers.some((n) => contextNumbers.has(n));
  const citesDecision = (ctx.similar || []).some(
    (d) => d.title && rec.why.includes(d.title)
  );
  return hasRealNumber && (citesDecision || ctx.similar.length === 0);
}

async function recommend(projectId, question) {
  const ctx = await buildContext(projectId);
  if (!ctx) return { error: { status: 404, message: 'Project not found' } };

  // Abstention path (PDF 04 §8: abstain when the evidence is absent).
  // If CONTINUUM holds no similar past decision for this project, there
  // is nothing to base a recommendation on — say so plainly instead of
  // letting the templated fallback answer anyway.
  if (!ctx.similar.length) {
    return {
      project: { id: String(ctx.project._id), name: ctx.project.name, status: ctx.project.status },
      forecast: ctx.forecast,
      insight: ctx.insight?.insight || null,
      similarDecisions: [],
      citations: [],
      recommendation: null,
      source: 'abstained',
      abstained: true,
      abstentionMessage:
        "I don't have a past decision to base this on — no similar past decisions are recorded in CONTINUUM for this project. Record a decision first, then ask again.",
      llmAvailable: llmConfigured(),
      llmNote: null,
    };
  }

  const text = contextText(ctx, question);
  let source = 'templated-fallback';
  let llmNote = llmConfigured()
    ? 'LLM reply did not cite the project data, so the templated recommendation was used instead.'
    : 'No LLM API key is set, so this is the templated recommendation (set LLM_API_KEY to enable live AI answers).';
  let recommendation = null;
  const llm = await askLLM({ question, context: text });
  if (llm && llmCitesData(llm, ctx, text)) {
    recommendation = llm;
    source = 'llm';
    llmNote = null;
  } else {
    recommendation = await templatedRecommendation(ctx);
  }
  const citations = ctx.similar.map((d) => ({
    id: String(d._id),
    title: d.title,
    projectId: d.projectId?._id ? String(d.projectId._id) : d.projectId ? String(d.projectId) : null,
    projectName: d.projectId?.name || null,
    category: d.category,
    outcome: d.outcome,
    date: d.date,
  }));
  return {
    project: { id: String(ctx.project._id), name: ctx.project.name, status: ctx.project.status },
    forecast: ctx.forecast,
    insight: ctx.insight?.insight || null,
    similarDecisions: ctx.similar.map((d) => ({
      id: String(d._id),
      title: d.title,
      reason: d.reason,
      category: d.category,
      outcome: d.outcome,
      projectId: d.projectId?._id ? String(d.projectId._id) : d.projectId ? String(d.projectId) : null,
      projectName: d.projectId?.name || null,
    })),
    citations,
    recommendation,
    source,
    abstained: false,
    llmAvailable: llmConfigured(),
    llmNote,
  };
}

// POST /api/studio/ask — ask the assistant a question about a project.
router.post('/ask', async (req, res, next) => {
  try {
    const { projectId, question } = req.body || {};
    if (!isObjectId(projectId)) {
      return res.status(400).json({ success: false, message: 'A valid projectId is required' });
    }
    if (!question || !String(question).trim()) {
      return res.status(400).json({ success: false, message: 'A question is required' });
    }
    const result = await recommend(projectId, String(question).trim());
    if (result.error) {
      return res.status(result.error.status).json({ success: false, message: result.error.message });
    }
    return res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
});

// GET /api/studio/recommendations/:projectId — recommendation without a
// question (default question: how to reduce delay on this project).
router.get('/recommendations/:projectId', async (req, res, next) => {
  try {
    if (!isObjectId(req.params.projectId)) {
      return res.status(400).json({ success: false, message: 'Invalid project id' });
    }
    const result = await recommend(
      req.params.projectId,
      'How can I reduce delay on this project?'
    );
    if (result.error) {
      return res.status(result.error.status).json({ success: false, message: result.error.message });
    }
    return res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
});

// POST /api/studio/simulate — Scenario Simulator (Phase 6). Re-runs the
// FORECAST calculation with changed team size / deadline / scope.
// Simulated predictions are NOT saved.
router.post('/simulate', authorize('admin', 'manager'), async (req, res, next) => {
  try {
    const { projectId, teamSizeDelta = 0, deadlineDaysDelta = 0, scopeChangesDelta = 0 } = req.body || {};
    if (!isObjectId(projectId)) {
      return res.status(400).json({ success: false, message: 'A valid projectId is required' });
    }
    for (const [name, value, min, max] of [
      ['teamSizeDelta', teamSizeDelta, -5, 5],
      ['deadlineDaysDelta', deadlineDaysDelta, -30, 30],
      ['scopeChangesDelta', scopeChangesDelta, -5, 5],
    ]) {
      if (!Number.isInteger(value) || value < min || value > max) {
        return res.status(400).json({
          success: false,
          message: `${name} must be a whole number between ${min} and ${max}`,
        });
      }
    }
    const project = await Project.findById(projectId);
    if (!project) {
      return res.status(404).json({ success: false, message: 'Project not found' });
    }
    const [current, simulated] = await Promise.all([
      predictOrFallback(projectId, {}),
      predictOrFallback(projectId, { teamSizeDelta, deadlineDaysDelta, scopeChangesDelta }),
    ]);
    return res.json({
      success: true,
      data: {
        project: { id: String(project._id), name: project.name },
        overrides: { teamSizeDelta, deadlineDaysDelta, scopeChangesDelta },
        current,
        simulated,
        daysSaved: current.predictedDays - simulated.predictedDays,
        successChange: +(simulated.successProbability - current.successProbability).toFixed(1),
      },
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
