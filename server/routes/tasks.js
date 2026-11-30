const express = require('express');
const Task = require('../models/Task');
const Project = require('../models/Project');
const { protect, authorize } = require('../middleware/auth');
const { parsePagination, paginationMeta } = require('../utils/pagination');

const router = express.Router();

// All task routes need a login.
router.use(protect);

// Recompute a project's progress % from its tasks (done / total).
const refreshProjectProgress = async (projectId) => {
  const tasks = await Task.find({ projectId });
  const total = tasks.length;
  const done = tasks.filter((t) => t.status === 'done').length;
  const progress = total === 0 ? 0 : Math.round((done / total) * 100);
  await Project.findByIdAndUpdate(projectId, { progress });
  return progress;
};

// GET /api/tasks — filter with ?projectId= and/or ?assignedTo=, ?status=,
// ?milestoneId=, with ?limit= & ?skip= pagination.
router.get('/', async (req, res) => {
  try {
    const filter = {};
    if (req.query.projectId) filter.projectId = req.query.projectId;
    if (req.query.assignedTo) filter.assignedTo = req.query.assignedTo;
    if (req.query.status) filter.status = req.query.status;
    if (req.query.milestoneId) filter.milestoneId = req.query.milestoneId;
    const { limit, skip } = parsePagination(req);
    const [total, tasks] = await Promise.all([
      Task.countDocuments(filter),
      Task.find(filter)
        .populate('assignedTo', 'name title team')
        .populate('projectId', 'name status')
        .populate('milestoneId', 'title targetDate status')
        .populate('dependsOn', 'title status')
        .sort({ dueDate: 1 })
        .skip(skip)
        .limit(limit),
    ]);
    return res.json({ success: true, data: tasks, pagination: paginationMeta(total, { limit, skip }) });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/tasks/:id
router.get('/:id', async (req, res) => {
  try {
    const task = await Task.findById(req.params.id)
      .populate('assignedTo', 'name title team')
      .populate('milestoneId', 'title targetDate status')
      .populate('dependsOn', 'title status');
    if (!task) return res.status(404).json({ success: false, message: 'Task not found' });
    return res.json({ success: true, data: task });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/tasks — any logged-in user can create; assigning is a manager/admin job in the UI.
router.post('/', async (req, res) => {
  try {
    const task = await Task.create(req.body);
    await refreshProjectProgress(task.projectId);
    return res.status(201).json({ success: true, data: task });
  } catch (err) {
    const status = err.name === 'ValidationError' ? 400 : 500;
    return res.status(status).json({ success: false, message: err.message });
  }
});

// PUT /api/tasks/:id — status updates (todo -> in-progress -> done) refresh project progress.
// NOTE: findByIdAndUpdate does not run the pre('save') hook, so completedAt
// is stamped here, not in the model hook (the hook only covers .save()).
router.put('/:id', async (req, res) => {
  try {
    const update = { ...req.body };
    if (update.status === 'done') update.completedAt = new Date();
    else if (update.status !== undefined) update.completedAt = null;
    const task = await Task.findByIdAndUpdate(req.params.id, update, {
      new: true,
      runValidators: true,
    });
    if (!task) return res.status(404).json({ success: false, message: 'Task not found' });
    await refreshProjectProgress(task.projectId);
    return res.json({ success: true, data: task });
  } catch (err) {
    const status = err.name === 'ValidationError' ? 400 : 500;
    return res.status(status).json({ success: false, message: err.message });
  }
});

// DELETE /api/tasks/:id
router.delete('/:id', authorize('admin', 'manager'), async (req, res) => {
  try {
    const task = await Task.findByIdAndDelete(req.params.id);
    if (!task) return res.status(404).json({ success: false, message: 'Task not found' });
    await refreshProjectProgress(task.projectId);
    return res.json({ success: true, data: { id: req.params.id } });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
