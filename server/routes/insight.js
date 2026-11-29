const express = require('express');
const { protect } = require('../middleware/auth');
const { analyse } = require('../services/pythonService');

const router = express.Router();

// All INSIGHT routes need a signed-in user (same JWT as the rest of the API).
router.use(protect);

// GET /api/insight/delay-causes — why projects are delayed (% by delayReason).
router.get('/delay-causes', async (req, res, next) => {
  try {
    const data = await analyse('/analyse/delay-causes');
    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
});

// GET /api/insight/performance — delayed vs on-time by team / manager,
// average delay days, scope-change frequency vs delay.
router.get('/performance', async (req, res, next) => {
  try {
    const data = await analyse('/analyse/performance');
    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
});

// GET /api/insight/resources — tasks completed per employee, open-task load.
router.get('/resources', async (req, res, next) => {
  try {
    const data = await analyse('/analyse/resources');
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
    const data = await analyse(`/analyse/project/${req.params.id}`);
    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
