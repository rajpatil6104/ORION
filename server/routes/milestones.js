const express = require('express');
const Milestone = require('../models/Milestone');
const { effectiveStatus } = require('../models/Milestone');
const Project = require('../models/Project');
const Task = require('../models/Task');
const { protect, authorize } = require('../middleware/auth');
const { parsePagination, paginationMeta } = require('../utils/pagination');

const router = express.Router();

// All milestone routes need a login; writes need admin or manager.
router.use(protect);

const withEffective = (m) => ({ ...m.toObject(), effectiveStatus: effectiveStatus(m) });

// Milestone tracker summary for one project (PDF 01 NX-007: milestones
// with target dates, owners, status and progress). "overdue" is derived
// from targetDate, never stored; "upcoming" = not completed, not overdue,
// due within 14 days. percentComplete is plain completed / total.
function trackerSummary(milestones) {
  const now = new Date();
  const in14Days = new Date(now.getTime() + 14 * 86400000);
  const summary = {
    total: milestones.length,
    completed: 0,
    inProgress: 0,
    planned: 0,
    overdue: 0,
    upcoming: 0,
    percentComplete: 0,
  };
  milestones.forEach((m) => {
    const eff = effectiveStatus(m);
    if (eff === 'completed') summary.completed += 1;
    else if (eff === 'overdue') summary.overdue += 1;
    else if (eff === 'in-progress') summary.inProgress += 1;
    else summary.planned += 1;
    if (eff !== 'completed' && eff !== 'overdue' && m.targetDate <= in14Days) summary.upcoming += 1;
  });
  summary.percentComplete = summary.total === 0 ? 0 : Math.round((summary.completed / summary.total) * 100);
  return summary;
}

// GET /api/milestones — filter with ?projectId= and/or ?status=
// (status matches the stored status; use effectiveStatus in the response
// for the overdue view), ?limit= & ?skip= pagination.
router.get('/', async (req, res) => {
  try {
    const filter = {};
    if (req.query.projectId) filter.projectId = req.query.projectId;
    if (req.query.status) filter.status = req.query.status;
    const { limit, skip } = parsePagination(req);
    const [total, milestones] = await Promise.all([
      Milestone.countDocuments(filter),
      Milestone.find(filter)
        .populate('owner', 'name title')
        .populate('projectId', 'name status')
        .sort({ targetDate: 1 })
        .skip(skip)
        .limit(limit),
    ]);
    return res.json({
      success: true,
      data: milestones.map(withEffective),
      pagination: paginationMeta(total, { limit, skip }),
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

// GET /api/milestones/project/:projectId/tracker — tracker summary only.
router.get('/project/:projectId/tracker', async (req, res) => {
  try {
    const project = await Project.findById(req.params.projectId);
    if (!project) return res.status(404).json({ success: false, message: 'Project not found' });
    const milestones = await Milestone.find({ projectId: project._id });
    return res.json({ success: true, data: trackerSummary(milestones) });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

// GET /api/milestones/project/:projectId — milestones of one project,
// in display order, with the tracker summary alongside.
router.get('/project/:projectId', async (req, res) => {
  try {
    const project = await Project.findById(req.params.projectId);
    if (!project) return res.status(404).json({ success: false, message: 'Project not found' });
    const milestones = await Milestone.find({ projectId: project._id })
      .populate('owner', 'name title')
      .sort({ order: 1, targetDate: 1 });
    return res.json({
      success: true,
      data: { milestones: milestones.map(withEffective), tracker: trackerSummary(milestones) },
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

// GET /api/milestones/:id
router.get('/:id', async (req, res) => {
  try {
    const milestone = await Milestone.findById(req.params.id)
      .populate('owner', 'name title')
      .populate('projectId', 'name status');
    if (!milestone) return res.status(404).json({ success: false, message: 'Milestone not found' });
    return res.json({ success: true, data: withEffective(milestone) });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

// POST /api/milestones — project must exist; order defaults to the end.
router.post('/', authorize('admin', 'manager'), async (req, res) => {
  try {
    const project = await Project.findById(req.body.projectId);
    if (!project) return res.status(400).json({ success: false, message: 'Project not found' });
    const order = req.body.order !== undefined
      ? req.body.order
      : await Milestone.countDocuments({ projectId: project._id });
    const milestone = await Milestone.create({ ...req.body, order });
    return res.status(201).json({ success: true, data: withEffective(milestone) });
  } catch (err) {
    const status = err.name === 'ValidationError' ? 400 : 500;
    return res.status(status).json({ success: false, message: status === 500 ? 'Server error — please try again later.' : err.message });
  }
});

// PUT /api/milestones/:id — findByIdAndUpdate skips the pre('save')
// hook, so completedAt is stamped here (same pattern as tasks.js).
router.put('/:id', authorize('admin', 'manager'), async (req, res) => {
  try {
    const update = { ...req.body };
    if (update.status === 'completed') update.completedAt = new Date();
    else if (update.status !== undefined) update.completedAt = null;
    const milestone = await Milestone.findByIdAndUpdate(req.params.id, update, {
      new: true,
      runValidators: true,
    }).populate('owner', 'name title');
    if (!milestone) return res.status(404).json({ success: false, message: 'Milestone not found' });
    return res.json({ success: true, data: withEffective(milestone) });
  } catch (err) {
    const status = err.name === 'ValidationError' ? 400 : 500;
    return res.status(status).json({ success: false, message: status === 500 ? 'Server error — please try again later.' : err.message });
  }
});

// DELETE /api/milestones/:id — tasks linked to it are unlinked, not deleted.
router.delete('/:id', authorize('admin'), async (req, res) => {
  try {
    const milestone = await Milestone.findByIdAndDelete(req.params.id);
    if (!milestone) return res.status(404).json({ success: false, message: 'Milestone not found' });
    await Task.updateMany({ milestoneId: milestone._id }, { $set: { milestoneId: null } });
    return res.json({ success: true, data: { id: req.params.id } });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

module.exports = router;
