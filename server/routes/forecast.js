const express = require('express');
const { protect } = require('../middleware/auth');
const { predict, analyse } = require('../services/pythonService');
const fallback = require('../services/nodeFallback');
const Prediction = require('../models/Prediction');
const Project = require('../models/Project');
const { actualOutcomeFor } = require('../utils/outcomes');

const router = express.Router();

// All FORECAST routes need a signed-in user (same JWT as the rest of the API).
router.use(protect);

function isObjectId(id) {
  return /^[a-f0-9]{24}$/i.test(id);
}

// Fallback policy (2026-11-30, live failure) — see routes/insight.js:
// the Python ml-service is PRIMARY; on ANY failure the same result is
// computed in Node from the same MongoDB and marked
// source: 'node-fallback'. A prediction made by the fallback is always
// the rule-based baseline (modelUsed: 'rule-based-baseline') — Node
// cannot load the trained .pkl files.
async function analyseOrFallback(path, fallbackFn) {
  try {
    return await analyse(path);
  } catch (err) {
    console.error(`FORECAST fallback for ${path}: Python service failed (${err.status || err.message}) — serving Node fallback`);
    return fallbackFn();
  }
}

async function predictOrFallback(projectId, overrides) {
  try {
    return await predict(`/predict/project/${projectId}`, { overrides });
  } catch (err) {
    console.error(`FORECAST fallback for /predict/project/${projectId}: Python service failed (${err.status || err.message}) — serving Node fallback`);
    return fallback.predictProject(projectId, overrides);
  }
}

// POST /api/forecast/predict/:projectId — run FORECAST for one project and
// SAVE the prediction (plan section 4: every prediction is saved, so
// predicted vs actual can be compared later).
router.post('/predict/:projectId', async (req, res, next) => {
  try {
    if (!isObjectId(req.params.projectId)) {
      return res.status(400).json({ success: false, message: 'Invalid project id' });
    }
    const project = await Project.findById(req.params.projectId);
    if (!project) {
      return res.status(404).json({ success: false, message: 'Project not found' });
    }
    const result = await predictOrFallback(req.params.projectId, req.body?.overrides || {});
    // If the project is already finished, its actual outcome is known
    // right now — record it on the new prediction instead of leaving
    // actualOutcome empty forever (P0 fix).
    const saved = await Prediction.create({
      projectId: project._id,
      successProbability: result.successProbability,
      riskLevel: result.riskLevel,
      predictedDays: result.predictedDays,
      predictedDelayDays: result.predictedDelayDays,
      modelUsed: result.modelUsed,
      topFactors: result.topFactors || [],
      actualOutcome: actualOutcomeFor(project),
    });
    return res.status(201).json({
      success: true,
      data: { ...result, predictionId: saved._id, savedAt: saved.date, actualOutcome: saved.actualOutcome },
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/forecast/history/:projectId — saved predictions, newest first.
router.get('/history/:projectId', async (req, res, next) => {
  try {
    if (!isObjectId(req.params.projectId)) {
      return res.status(400).json({ success: false, message: 'Invalid project id' });
    }
    const history = await Prediction.find({ projectId: req.params.projectId })
      .sort({ date: -1 })
      .limit(20);
    return res.json({ success: true, data: history });
  } catch (err) {
    return next(err);
  }
});

// GET /api/forecast/accuracy — training metrics + live predicted-vs-actual.
router.get('/accuracy', async (req, res, next) => {
  try {
    const data = await analyseOrFallback('/predict/accuracy', () => fallback.forecastAccuracy());
    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
});

// GET /api/forecast/models — which models are trained and how accurate.
router.get('/models', async (req, res, next) => {
  try {
    const data = await analyseOrFallback('/predict/models', () => fallback.forecastModels());
    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
