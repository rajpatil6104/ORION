const express = require('express');
const Client = require('../models/Client');
const Project = require('../models/Project');
const Task = require('../models/Task');
const { protect, authorize } = require('../middleware/auth');
const { parsePagination, paginationMeta } = require('../utils/pagination');

const router = express.Router();

// All client routes need a login; writes need admin or manager.
router.use(protect);

// Portfolio numbers for a set of clients: per client, project count,
// active-project count and total task count across those projects.
// (PDF 03 §5.5 client directory: Active Projects Count.)
async function portfolioFor(clientIds) {
  const byClient = {};
  clientIds.forEach((id) => {
    byClient[String(id)] = { projectCount: 0, activeProjects: 0, totalTasks: 0 };
  });
  if (clientIds.length === 0) return byClient;

  const projects = await Project.find({ clientId: { $in: clientIds } }).select('_id clientId status');
  const projectIds = projects.map((p) => p._id);
  projects.forEach((p) => {
    const entry = byClient[String(p.clientId)];
    if (!entry) return;
    entry.projectCount += 1;
    if (p.status === 'active') entry.activeProjects += 1;
  });

  if (projectIds.length > 0) {
    const taskCounts = await Task.aggregate([
      { $match: { projectId: { $in: projectIds } } },
      { $group: { _id: '$projectId', count: { $sum: 1 } } },
    ]);
    const projectToClient = Object.fromEntries(
      projects.map((p) => [String(p._id), String(p.clientId)])
    );
    taskCounts.forEach((c) => {
      const entry = byClient[projectToClient[String(c._id)]];
      if (entry) entry.totalTasks += c.count;
    });
  }
  return byClient;
}

// GET /api/clients — list with ?q= (name/industry/contact search),
// ?status=active|prospect|inactive, ?limit= & ?skip= pagination.
// Each client carries its portfolio numbers.
router.get('/', async (req, res) => {
  try {
    const filter = {};
    if (req.query.status) filter.status = req.query.status;
    if (req.query.q) {
      const q = new RegExp(req.query.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ name: q }, { industry: q }, { contactName: q }];
    }
    const { limit, skip } = parsePagination(req);
    const [total, clients] = await Promise.all([
      Client.countDocuments(filter),
      Client.find(filter).sort({ name: 1 }).skip(skip).limit(limit),
    ]);
    const portfolio = await portfolioFor(clients.map((c) => c._id));
    const data = clients.map((c) => ({ ...c.toObject(), ...portfolio[String(c._id)] }));
    return res.json({ success: true, data, pagination: paginationMeta(total, { limit, skip }) });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

// GET /api/clients/:id — client + portfolio: linked projects with their
// task counts, so the detail page is a real portfolio view, not a shell.
router.get('/:id', async (req, res) => {
  try {
    const client = await Client.findById(req.params.id);
    if (!client) return res.status(404).json({ success: false, message: 'Client not found' });
    const projects = await Project.find({ clientId: client._id })
      .populate('managerId', 'name email')
      .sort({ createdAt: -1 });
    const taskCounts = await Task.aggregate([
      { $match: { projectId: { $in: projects.map((p) => p._id) } } },
      { $group: { _id: '$projectId', total: { $sum: 1 }, done: { $sum: { $cond: [{ $eq: ['$status', 'done'] }, 1, 0] } } } },
    ]);
    const countsByProject = Object.fromEntries(
      taskCounts.map((c) => [String(c._id), { totalTasks: c.total, doneTasks: c.done }])
    );
    const portfolioProjects = projects.map((p) => ({
      ...p.toObject(),
      ...(countsByProject[String(p._id)] || { totalTasks: 0, doneTasks: 0 }),
    }));
    const portfolio = {
      projectCount: projects.length,
      activeProjects: projects.filter((p) => p.status === 'active').length,
      totalTasks: portfolioProjects.reduce((sum, p) => sum + p.totalTasks, 0),
      doneTasks: portfolioProjects.reduce((sum, p) => sum + p.doneTasks, 0),
    };
    return res.json({ success: true, data: { ...client.toObject(), ...portfolio, projects: portfolioProjects } });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

// POST /api/clients
router.post('/', authorize('admin', 'manager'), async (req, res) => {
  try {
    const client = await Client.create(req.body);
    return res.status(201).json({ success: true, data: client });
  } catch (err) {
    const status = err.name === 'ValidationError' || err.code === 11000 ? 400 : 500;
    return res.status(status).json({ success: false, message: status === 500 ? 'Server error — please try again later.' : err.message });
  }
});

// PUT /api/clients/:id
router.put('/:id', authorize('admin', 'manager'), async (req, res) => {
  try {
    const client = await Client.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true,
    });
    if (!client) return res.status(404).json({ success: false, message: 'Client not found' });
    return res.json({ success: true, data: client });
  } catch (err) {
    const status = err.name === 'ValidationError' || err.code === 11000 ? 400 : 500;
    return res.status(status).json({ success: false, message: status === 500 ? 'Server error — please try again later.' : err.message });
  }
});

// DELETE /api/clients/:id — refused while projects still reference the
// client (re-point those projects first); deleting a client must never
// silently orphan project records.
router.delete('/:id', authorize('admin'), async (req, res) => {
  try {
    const linked = await Project.countDocuments({ clientId: req.params.id });
    if (linked > 0) {
      return res.status(400).json({
        success: false,
        message: `Cannot delete: ${linked} project${linked === 1 ? '' : 's'} still linked to this client`,
      });
    }
    const client = await Client.findByIdAndDelete(req.params.id);
    if (!client) return res.status(404).json({ success: false, message: 'Client not found' });
    return res.json({ success: true, data: { id: req.params.id } });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

module.exports = router;
