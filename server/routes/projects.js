const express = require('express');
const Project = require('../models/Project');
const Task = require('../models/Task');
const Decision = require('../models/Decision');
const Prediction = require('../models/Prediction');
const Milestone = require('../models/Milestone');
const { protect, authorize } = require('../middleware/auth');
const { parsePagination, paginationMeta } = require('../utils/pagination');
const { backfillActualOutcome } = require('../utils/outcomes');

const router = express.Router();

// All project routes need a login; writes need admin or manager.
router.use(protect);

// GET /api/projects — list, optionally filtered by ?status= / ?managerId=
// / ?clientId=, with ?limit= & ?skip= pagination.
router.get('/', async (req, res) => {
  try {
    const filter = {};
    if (req.query.status) filter.status = req.query.status;
    if (req.query.managerId) filter.managerId = req.query.managerId;
    if (req.query.clientId) filter.clientId = req.query.clientId;
    const { limit, skip } = parsePagination(req);
    const [total, projects] = await Promise.all([
      Project.countDocuments(filter),
      Project.find(filter)
        .populate('managerId', 'name email')
        .populate('clientId', 'name industry status')
        .populate('team', 'name title team')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
    ]);
    return res.json({ success: true, data: projects, pagination: paginationMeta(total, { limit, skip }) });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

// GET /api/projects/:id
router.get('/:id', async (req, res) => {
  try {
    const project = await Project.findById(req.params.id)
      .populate('managerId', 'name email')
      .populate('clientId', 'name industry status')
      .populate('team', 'name title team');
    if (!project) return res.status(404).json({ success: false, message: 'Project not found' });
    return res.json({ success: true, data: project });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

// GET /api/projects/:id/timeline — project detail hub: tasks + decisions + predictions.
router.get('/:id/timeline', async (req, res) => {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) return res.status(404).json({ success: false, message: 'Project not found' });
    const [tasks, decisions, predictions] = await Promise.all([
      Task.find({ projectId: project._id })
        .populate('assignedTo', 'name title')
        .populate('milestoneId', 'title targetDate status')
        .sort({ dueDate: 1 }),
      Decision.find({ projectId: project._id }).populate('decidedBy', 'name').populate('approvedBy', 'name').sort({ date: -1 }),
      Prediction.find({ projectId: project._id }).sort({ date: -1 }),
    ]);
    return res.json({ success: true, data: { project, tasks, decisions, predictions } });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

// POST /api/projects — the manager creating the project is recorded as managerId.
router.post('/', authorize('admin', 'manager'), async (req, res) => {
  try {
    const project = await Project.create({ ...req.body, managerId: req.body.managerId || req.user._id });
    return res.status(201).json({ success: true, data: project });
  } catch (err) {
    const status = err.name === 'ValidationError' ? 400 : 500;
    return res.status(status).json({ success: false, message: status === 500 ? 'Server error — please try again later.' : err.message });
  }
});

// PUT /api/projects/:id — when a project is marked completed, stamp
// actualEndDate (today, if none was given) and backfill the actual
// outcome onto its saved predictions, so /predict/accuracy finally has
// labelled outcomes (P0 fix — actualOutcome was never written).
router.put('/:id', authorize('admin', 'manager'), async (req, res) => {
  try {
    const existing = await Project.findById(req.params.id);
    if (!existing) return res.status(404).json({ success: false, message: 'Project not found' });
    const update = { ...req.body };
    if (update.status === 'completed' && !update.actualEndDate && !existing.actualEndDate) {
      update.actualEndDate = new Date();
    }
    const project = await Project.findByIdAndUpdate(req.params.id, update, {
      new: true,
      runValidators: true,
    });
    if (['completed', 'delayed'].includes(project.status)) {
      await backfillActualOutcome(project);
    }
    return res.json({ success: true, data: project });
  } catch (err) {
    const status = err.name === 'ValidationError' ? 400 : 500;
    return res.status(status).json({ success: false, message: status === 500 ? 'Server error — please try again later.' : err.message });
  }
});

// DELETE /api/projects/:id — removes the project and its tasks/decisions/predictions/milestones.
router.delete('/:id', authorize('admin'), async (req, res) => {
  try {
    const project = await Project.findByIdAndDelete(req.params.id);
    if (!project) return res.status(404).json({ success: false, message: 'Project not found' });
    await Promise.all([
      Task.deleteMany({ projectId: project._id }),
      Decision.deleteMany({ projectId: project._id }),
      Prediction.deleteMany({ projectId: project._id }),
      Milestone.deleteMany({ projectId: project._id }),
    ]);
    return res.json({ success: true, data: { id: req.params.id } });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

module.exports = router;
