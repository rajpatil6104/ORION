const express = require('express');
const Employee = require('../models/Employee');
const Task = require('../models/Task');
const { protect, authorize } = require('../middleware/auth');
const { parsePagination, paginationMeta } = require('../utils/pagination');

const router = express.Router();

// All employee routes need a login; writes need admin or manager.
router.use(protect);

// GET /api/employees — list all, optionally filtered by ?team=
// (legacy string label) or ?teamId=, with ?limit= & ?skip= pagination.
router.get('/', async (req, res) => {
  try {
    const filter = {};
    if (req.query.team) filter.team = req.query.team;
    if (req.query.teamId) filter.teamId = req.query.teamId;
    const { limit, skip } = parsePagination(req);
    const [total, employees] = await Promise.all([
      Employee.countDocuments(filter),
      Employee.find(filter).populate('teamId', 'name').sort({ name: 1 }).skip(skip).limit(limit),
    ]);
    // Attach a simple workload count (open tasks per person) for the Employees page.
    const counts = await Task.aggregate([
      { $match: { status: { $ne: 'done' } } },
      { $group: { _id: '$assignedTo', openTasks: { $sum: 1 } } },
    ]);
    const openByEmployee = Object.fromEntries(counts.map((c) => [String(c._id), c.openTasks]));
    const data = employees.map((e) => ({
      ...e.toObject(),
      openTasks: openByEmployee[String(e._id)] || 0,
    }));
    return res.json({ success: true, data, pagination: paginationMeta(total, { limit, skip }) });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

// GET /api/employees/:id
router.get('/:id', async (req, res) => {
  try {
    const employee = await Employee.findById(req.params.id).populate('teamId', 'name');
    if (!employee) return res.status(404).json({ success: false, message: 'Employee not found' });
    return res.json({ success: true, data: employee });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

// POST /api/employees
router.post('/', authorize('admin', 'manager'), async (req, res) => {
  try {
    const employee = await Employee.create(req.body);
    return res.status(201).json({ success: true, data: employee });
  } catch (err) {
    const status = err.name === 'ValidationError' || err.code === 11000 ? 400 : 500;
    return res.status(status).json({ success: false, message: status === 500 ? 'Server error — please try again later.' : err.message });
  }
});

// PUT /api/employees/:id
router.put('/:id', authorize('admin', 'manager'), async (req, res) => {
  try {
    const employee = await Employee.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true,
    });
    if (!employee) return res.status(404).json({ success: false, message: 'Employee not found' });
    return res.json({ success: true, data: employee });
  } catch (err) {
    const status = err.name === 'ValidationError' || err.code === 11000 ? 400 : 500;
    return res.status(status).json({ success: false, message: status === 500 ? 'Server error — please try again later.' : err.message });
  }
});

// DELETE /api/employees/:id
router.delete('/:id', authorize('admin'), async (req, res) => {
  try {
    const employee = await Employee.findByIdAndDelete(req.params.id);
    if (!employee) return res.status(404).json({ success: false, message: 'Employee not found' });
    return res.json({ success: true, data: { id: req.params.id } });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

module.exports = router;
