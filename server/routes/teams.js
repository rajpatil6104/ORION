const express = require('express');
const Team = require('../models/Team');
const Employee = require('../models/Employee');
const Project = require('../models/Project');
const Task = require('../models/Task');
const { protect, authorize } = require('../middleware/auth');
const { parsePagination, paginationMeta } = require('../utils/pagination');

const router = express.Router();

// All team routes need a login; writes need admin or manager.
router.use(protect);

// Keep Employee.teamId in sync with the Team's members array:
// members get teamId = this team; anyone removed from every team gets
// teamId = null. The plain Employee.team string is left untouched
// (see Employee.js — it is the legacy group label INSIGHT groups by).
async function syncMemberTeamIds(teamId, memberIds) {
  const ids = memberIds.map(String);
  await Employee.updateMany({ _id: { $in: memberIds } }, { $set: { teamId } });
  await Employee.updateMany(
    { teamId, _id: { $nin: memberIds } },
    { $set: { teamId: null } }
  );
  return ids;
}

// Basic capacity (PDF 01 NX-012/013, basic version only): counts from
// real open tasks — no invented utilisation formula. "Capacity" here is
// just the load the team is carrying: open tasks in total and per member,
// and how many members are available.
async function capacityFor(teams) {
  const memberIds = teams.flatMap((t) => t.members.map((m) => m._id || m));
  const counts = memberIds.length
    ? await Task.aggregate([
      { $match: { assignedTo: { $in: memberIds }, status: { $ne: 'done' } } },
      { $group: { _id: '$assignedTo', openTasks: { $sum: 1 } } },
    ])
    : [];
  const openByEmployee = Object.fromEntries(counts.map((c) => [String(c._id), c.openTasks]));
  return teams.map((t) => {
    const members = t.members.map((m) => ({
      ...(m.toObject ? m.toObject() : m),
      openTasks: openByEmployee[String(m._id || m)] || 0,
    }));
    const openTasks = members.reduce((sum, m) => sum + m.openTasks, 0);
    return {
      memberCount: members.length,
      openTasks,
      availableMembers: members.filter((m) => m.availabilityStatus === 'available').length,
      // Plain arithmetic (total open tasks / members), labelled as such.
      avgOpenTasksPerMember: members.length === 0 ? 0 : Math.round((openTasks / members.length) * 10) / 10,
      members,
    };
  });
}

// Active projects a team is working on: projects whose team array
// contains at least one of the team's members.
async function activeProjectsFor(teams) {
  const result = {};
  await Promise.all(teams.map(async (t) => {
    const memberIds = t.members.map((m) => m._id || m);
    result[String(t._id)] = memberIds.length
      ? await Project.countDocuments({ team: { $in: memberIds }, status: 'active' })
      : 0;
  }));
  return result;
}

// GET /api/teams — list with member counts + capacity, ?limit= & ?skip=.
router.get('/', async (req, res) => {
  try {
    const { limit, skip } = parsePagination(req);
    const [total, teams] = await Promise.all([
      Team.countDocuments({}),
      Team.find({})
        .populate('lead', 'name title')
        .populate('members', 'name title email availabilityStatus team')
        .sort({ name: 1 })
        .skip(skip)
        .limit(limit),
    ]);
    const [capacity, activeProjects] = await Promise.all([
      capacityFor(teams),
      activeProjectsFor(teams),
    ]);
    const data = teams.map((t, i) => ({
      ...t.toObject(),
      ...capacity[i],
      activeProjects: activeProjects[String(t._id)] || 0,
    }));
    return res.json({ success: true, data, pagination: paginationMeta(total, { limit, skip }) });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

// GET /api/teams/:id — team + members with workload + capacity.
router.get('/:id', async (req, res) => {
  try {
    const team = await Team.findById(req.params.id)
      .populate('lead', 'name title email')
      .populate('members', 'name title email skills availabilityStatus team');
    if (!team) return res.status(404).json({ success: false, message: 'Team not found' });
    const [capacity] = await capacityFor([team]);
    const activeProjects = await Project.countDocuments({
      team: { $in: team.members.map((m) => m._id) },
      status: 'active',
    });
    return res.json({
      success: true,
      data: { ...team.toObject(), ...capacity, activeProjects },
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

// POST /api/teams — lead, if given, is added to members automatically.
// The name is checked explicitly (not only via the unique index) so a
// duplicate is rejected even before the index has finished building.
router.post('/', authorize('admin', 'manager'), async (req, res) => {
  try {
    if (req.body.name && await Team.findOne({ name: req.body.name.trim() })) {
      return res.status(400).json({ success: false, message: 'A team with this name already exists' });
    }
    const members = [...new Set((req.body.members || []).map(String))];
    if (req.body.lead && !members.includes(String(req.body.lead))) members.push(String(req.body.lead));
    const team = await Team.create({ ...req.body, members });
    await syncMemberTeamIds(team._id, team.members);
    const populated = await Team.findById(team._id)
      .populate('lead', 'name title')
      .populate('members', 'name title email availabilityStatus team');
    return res.status(201).json({ success: true, data: populated });
  } catch (err) {
    const status = err.name === 'ValidationError' || err.code === 11000 ? 400 : 500;
    return res.status(status).json({ success: false, message: status === 500 ? 'Server error — please try again later.' : err.message });
  }
});

// PUT /api/teams/:id — members array replaces the old one; teamIds re-synced.
router.put('/:id', authorize('admin', 'manager'), async (req, res) => {
  try {
    if (req.body.name) {
      const clash = await Team.findOne({ name: req.body.name.trim(), _id: { $ne: req.params.id } });
      if (clash) {
        return res.status(400).json({ success: false, message: 'A team with this name already exists' });
      }
    }
    const update = { ...req.body };
    if (update.members) {
      update.members = [...new Set(update.members.map(String))];
      if (update.lead && !update.members.includes(String(update.lead))) update.members.push(String(update.lead));
    }
    const team = await Team.findByIdAndUpdate(req.params.id, update, {
      new: true,
      runValidators: true,
    }).populate('lead', 'name title').populate('members', 'name title email availabilityStatus team');
    if (!team) return res.status(404).json({ success: false, message: 'Team not found' });
    if (update.members) await syncMemberTeamIds(team._id, team.members);
    return res.json({ success: true, data: team });
  } catch (err) {
    const status = err.name === 'ValidationError' || err.code === 11000 ? 400 : 500;
    return res.status(status).json({ success: false, message: status === 500 ? 'Server error — please try again later.' : err.message });
  }
});

// POST /api/teams/:id/members — add one member.
router.post('/:id/members', authorize('admin', 'manager'), async (req, res) => {
  try {
    const employee = await Employee.findById(req.body.employeeId);
    if (!employee) return res.status(400).json({ success: false, message: 'Employee not found' });
    const team = await Team.findByIdAndUpdate(
      req.params.id,
      { $addToSet: { members: employee._id } },
      { new: true }
    ).populate('lead', 'name title').populate('members', 'name title email availabilityStatus team');
    if (!team) return res.status(404).json({ success: false, message: 'Team not found' });
    await syncMemberTeamIds(team._id, team.members);
    return res.json({ success: true, data: team });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

// DELETE /api/teams/:id/members/:employeeId — remove one member.
router.delete('/:id/members/:employeeId', authorize('admin', 'manager'), async (req, res) => {
  try {
    const team = await Team.findByIdAndUpdate(
      req.params.id,
      { $pull: { members: req.params.employeeId } },
      { new: true }
    ).populate('lead', 'name title').populate('members', 'name title email availabilityStatus team');
    if (!team) return res.status(404).json({ success: false, message: 'Team not found' });
    await Employee.updateOne({ _id: req.params.employeeId, teamId: team._id }, { $set: { teamId: null } });
    return res.json({ success: true, data: team });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

// DELETE /api/teams/:id — members keep their Employee records; only
// their teamId link is cleared.
router.delete('/:id', authorize('admin'), async (req, res) => {
  try {
    const team = await Team.findByIdAndDelete(req.params.id);
    if (!team) return res.status(404).json({ success: false, message: 'Team not found' });
    await Employee.updateMany({ teamId: team._id }, { $set: { teamId: null } });
    return res.json({ success: true, data: { id: req.params.id } });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error — please try again later.' });
  }
});

module.exports = router;
