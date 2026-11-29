const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { protect } = require('../middleware/auth');

const router = express.Router();

const signToken = (user) =>
  jwt.sign({ id: user._id, role: user.role }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRE || '7d',
  });

const publicUser = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  role: user.role,
  employeeId: user.employeeId || null,
  createdAt: user.createdAt,
});

// POST /api/auth/register — open route. Role defaults to employee.
router.post('/register', async (req, res) => {
  try {
    const { name, email, password, role, employeeId } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ success: false, message: 'Name, email and password are required' });
    }
    if (password.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters' });
    }
    if (role && !['admin', 'manager', 'employee'].includes(role)) {
      return res.status(400).json({ success: false, message: 'Role must be admin, manager or employee' });
    }
    const existing = await User.findOne({ email: email.toLowerCase() });
    if (existing) {
      return res.status(400).json({ success: false, message: 'A user with this email already exists' });
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.create({
      name,
      email: email.toLowerCase(),
      passwordHash,
      role: role || 'employee',
      employeeId: employeeId || null,
    });
    return res.status(201).json({ success: true, data: { user: publicUser(user), token: signToken(user) } });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email and password are required' });
    }
    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ success: false, message: 'Invalid email or password' });
    }
    return res.json({ success: true, data: { user: publicUser(user), token: signToken(user) } });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/auth/me — who is logged in (JWT required).
router.get('/me', protect, (req, res) => res.json({ success: true, data: publicUser(req.user) }));

// GET /api/auth/users — user list for pickers (e.g. decision approver).
// Admin / manager only; returns public fields, never password hashes.
router.get('/users', protect, async (req, res) => {
  try {
    if (!['admin', 'manager'].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: 'Admin or manager role required' });
    }
    const users = await User.find({}).select('name email role').sort({ name: 1 });
    return res.json({ success: true, data: users.map(publicUser) });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
