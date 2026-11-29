const express = require('express');
const Project = require('../models/Project');
const Task = require('../models/Task');
const Decision = require('../models/Decision');
const Prediction = require('../models/Prediction');
const { protect, authorize } = require('../middleware/auth');

const router = express.Router();

// All project routes need a login; writes need admin or manager.
router.use(protect);

// GET /api/projects — list, optionally filtered by ?status= / ?managerId=
router.get('/', async (req, res) => {
  try {
    const filter = {};
    if (req.query.status) filter.status = req.query.status;
    if (req.query.managerId) filter.managerId = req.query.managerId;
    const projects = await Project.find(filter)
      .populate('managerId', 'name email')
      .populate('team', 'name title team')
      .sort({ createdAt: -1 });
    return res.json({ success: true, data: projects });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/projects/:id
router.get('/:id', async (req, res) => {
  try {
    const project = await Project.findById(req.params.id)
      .populate('managerId', 'name email')
      .populate('team', 'name title team');
    if (!project) return res.status(404).json({ success: false, message: 'Project not found' });
    return res.json({ success: true, data: project });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/projects/:id/timeline — project detail hub: tasks + decisions + predictions.
router.get('/:id/timeline', async (req, res) => {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) return res.status(404).json({ success: false, message: 'Project not found' });
    const [tasks, decisions, predictions] = await Promise.all([
      Task.find({ projectId: project._id }).populate('assignedTo', 'name title').sort({ dueDate: 1 }),
      Decision.find({ projectId: project._id }).populate('decidedBy', 'name').populate('approvedBy', 'name').sort({ date: -1 }),
      Prediction.find({ projectId: project._id }).sort({ date: -1 }),
    ]);
    return res.json({ success: true, data: { project, tasks, decisions, predictions } });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/projects — the manager creating the project is recorded as managerId.
router.post('/', authorize('admin', 'manager'), async (req, res) => {
  try {
    const project = await Project.create({ ...req.body, managerId: req.body.managerId || req.user._id });
    return res.status(201).json({ success: true, data: project });
  } catch (err) {
    const status = err.name === 'ValidationError' ? 400 : 500;
    return res.status(status).json({ success: false, message: err.message });
  }
});

// PUT /api/projects/:id
router.put('/:id', authorize('admin', 'manager'), async (req, res) => {
  try {
    const project = await Project.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true,
    });
    if (!project) return res.status(404).json({ success: false, message: 'Project not found' });
    return res.json({ success: true, data: project });
  } catch (err) {
    const status = err.name === 'ValidationError' ? 400 : 500;
    return res.status(status).json({ success: false, message: err.message });
  }
});

// DELETE /api/projects/:id — removes the project and its tasks/decisions/predictions.
router.delete('/:id', authorize('admin'), async (req, res) => {
  try {
    const project = await Project.findByIdAndDelete(req.params.id);
    if (!project) return res.status(404).json({ success: false, message: 'Project not found' });
    await Promise.all([
      Task.deleteMany({ projectId: project._id }),
      Decision.deleteMany({ projectId: project._id }),
      Prediction.deleteMany({ projectId: project._id }),
    ]);
    return res.json({ success: true, data: { id: req.params.id } });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
