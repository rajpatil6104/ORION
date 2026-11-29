const express = require('express');
const Decision = require('../models/Decision');
const { protect, authorize } = require('../middleware/auth');

const router = express.Router();

// All decision routes need a login; writes need admin or manager.
// NOTE (Phase 1 scope): only basic CRUD lives here. Keyword search and
// "similar past cases" are Phase 3 (CONTINUUM) work and are NOT built yet.
router.use(protect);

// GET /api/decisions — filter with ?projectId= and/or ?category=
router.get('/', async (req, res) => {
  try {
    const filter = {};
    if (req.query.projectId) filter.projectId = req.query.projectId;
    if (req.query.category) filter.category = req.query.category;
    const decisions = await Decision.find(filter)
      .populate('decidedBy', 'name')
      .populate('approvedBy', 'name')
      .sort({ date: -1 });
    return res.json({ success: true, data: decisions });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/decisions/:id
router.get('/:id', async (req, res) => {
  try {
    const decision = await Decision.findById(req.params.id)
      .populate('decidedBy', 'name')
      .populate('approvedBy', 'name');
    if (!decision) return res.status(404).json({ success: false, message: 'Decision not found' });
    return res.json({ success: true, data: decision });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/decisions — reason is required; decidedBy defaults to the logged-in user.
router.post('/', authorize('admin', 'manager'), async (req, res) => {
  try {
    const decision = await Decision.create({
      ...req.body,
      decidedBy: req.body.decidedBy || req.user._id,
    });
    return res.status(201).json({ success: true, data: decision });
  } catch (err) {
    const status = err.name === 'ValidationError' ? 400 : 500;
    return res.status(status).json({ success: false, message: err.message });
  }
});

// PUT /api/decisions/:id — outcome update only. The original `reason` is
// deliberately NOT updatable, so the memory stays honest (see the model).
router.put('/:id', authorize('admin', 'manager'), async (req, res) => {
  try {
    const allowed = {};
    if (req.body.outcome !== undefined) allowed.outcome = req.body.outcome;
    if (req.body.outcomeNotes !== undefined) allowed.outcomeNotes = req.body.outcomeNotes;
    if (req.body.linkedTaskIds !== undefined) allowed.linkedTaskIds = req.body.linkedTaskIds;
    const decision = await Decision.findByIdAndUpdate(req.params.id, allowed, {
      new: true,
      runValidators: true,
    });
    if (!decision) return res.status(404).json({ success: false, message: 'Decision not found' });
    return res.json({ success: true, data: decision });
  } catch (err) {
    const status = err.name === 'ValidationError' ? 400 : 500;
    return res.status(status).json({ success: false, message: err.message });
  }
});

// DELETE /api/decisions/:id
router.delete('/:id', authorize('admin'), async (req, res) => {
  try {
    const decision = await Decision.findByIdAndDelete(req.params.id);
    if (!decision) return res.status(404).json({ success: false, message: 'Decision not found' });
    return res.json({ success: true, data: { id: req.params.id } });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
