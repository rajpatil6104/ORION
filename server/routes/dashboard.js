const express = require('express');
const Project = require('../models/Project');
const Task = require('../models/Task');
const Employee = require('../models/Employee');
const Decision = require('../models/Decision');
const { protect } = require('../middleware/auth');

const router = express.Router();

// All dashboard routes need a login.
router.use(protect);

// GET /api/dashboard/summary
// Everything the Dashboard page needs in one call, computed from real data:
// stat-card counts, projects/tasks grouped by status (for the Chart.js
// charts), at-risk projects, recent decisions and upcoming deadlines.
// Nothing here is hard-coded — change the data and the numbers move.
router.get('/summary', async (req, res) => {
  try {
    const now = new Date();
    const inSevenDays = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    const [
      totalProjects,
      activeProjects,
      delayedProjects,
      completedProjects,
      totalTasks,
      tasksDone,
      tasksDueSoon,
      totalEmployees,
      decisionsRecorded,
      projectStatusGroups,
      taskStatusGroups,
      atRiskProjects,
      recentDecisions,
      upcomingDeadlines,
    ] = await Promise.all([
      Project.countDocuments(),
      Project.countDocuments({ status: 'active' }),
      Project.countDocuments({ status: 'delayed' }),
      Project.countDocuments({ status: 'completed' }),
      Task.countDocuments(),
      Task.countDocuments({ status: 'done' }),
      Task.countDocuments({ status: { $ne: 'done' }, dueDate: { $ne: null, $lte: inSevenDays } }),
      Employee.countDocuments(),
      Decision.countDocuments(),
      Project.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      Task.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      // At risk = delayed, or active but past its planned end date.
      Project.find({
        $or: [{ status: 'delayed' }, { status: 'active', plannedEndDate: { $lt: now } }],
      })
        .sort({ plannedEndDate: 1 })
        .limit(5)
        .lean(),
      Decision.find()
        .populate('projectId', 'name')
        .sort({ date: -1 })
        .limit(5)
        .lean(),
      Task.find({ status: { $ne: 'done' }, dueDate: { $ne: null, $lte: inSevenDays } })
        .populate('projectId', 'name')
        .populate('assignedTo', 'name title')
        .sort({ dueDate: 1 })
        .limit(8)
        .lean(),
    ]);

    return res.json({
      success: true,
      data: {
        counts: {
          totalProjects,
          activeProjects,
          delayedProjects,
          completedProjects,
          totalTasks,
          tasksDone,
          tasksDueSoon,
          totalEmployees,
          decisionsRecorded,
        },
        projectsByStatus: projectStatusGroups.map((g) => ({ status: g._id, count: g.count })),
        tasksByStatus: taskStatusGroups.map((g) => ({ status: g._id, count: g.count })),
        atRiskProjects,
        recentDecisions,
        upcomingDeadlines,
      },
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

module.exports = router;
