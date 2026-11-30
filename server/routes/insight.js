const express = require('express');
const { protect } = require('../middleware/auth');
const { analyse } = require('../services/pythonService');
const fallback = require('../services/nodeFallback');

const router = express.Router();

// All INSIGHT routes need a signed-in user (same JWT as the rest of the API).
router.use(protect);

// Fallback policy (2026-11-30, live failure): the Python ml-service is
// PRIMARY — when it answers, its numbers are used unchanged. When it
// fails for ANY reason (502 crash, 503, 401 token error, timeout,
// connection error), the same result is computed in Node from the same
// MongoDB (server/services/nodeFallback.js) and marked
// source: 'node-fallback'. The page must not 502 just because the
// Python process died; the ml-service crash itself is still a bug to
// fix from the Render Logs (see docs/render-ml-service.md).
async function analyseOrFallback(path, fallbackFn) {
  try {
    return await analyse(path);
  } catch (err) {
    console.error(`INSIGHT fallback for ${path}: Python service failed (${err.status || err.message}) — serving Node fallback`);
    return fallbackFn();
  }
}

// GET /api/insight/delay-causes — why projects are delayed (% by delayReason).
router.get('/delay-causes', async (req, res, next) => {
  try {
    const data = await analyseOrFallback('/analyse/delay-causes', () => fallback.delayCauses());
    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
});

// GET /api/insight/performance — delayed vs on-time by team / manager,
// average delay days, scope-change frequency vs delay.
router.get('/performance', async (req, res, next) => {
  try {
    const data = await analyseOrFallback('/analyse/performance', () => fallback.performance());
    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
});

// GET /api/insight/resources — tasks completed per employee, open-task load.
router.get('/resources', async (req, res, next) => {
  try {
    const data = await analyseOrFallback('/analyse/resources', () => fallback.resources());
    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
});

// GET /api/insight/project/:id — delay / progress analysis for one project.
// Declared after the fixed routes above so Express does not treat
// "delay-causes" etc. as a project id.
router.get('/project/:id', async (req, res, next) => {
  try {
    if (!/^[a-f0-9]{24}$/i.test(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid project id' });
    }
    const data = await analyseOrFallback(
      `/analyse/project/${req.params.id}`,
      () => fallback.projectAnalysis(req.params.id),
    );
    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
