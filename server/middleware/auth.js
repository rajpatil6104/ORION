const jwt = require('jsonwebtoken');
const User = require('../models/User');

/**
 * protect — verify the JWT from `Authorization: Bearer <token>` and
 * attach the logged-in user (without the password hash) to req.user.
 * Returns 401 when the token is missing, expired or invalid.
 */
const protect = async (req, res, next) => {
  let token;
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    token = req.headers.authorization.split(' ')[1];
  }
  if (!token) {
    return res.status(401).json({ success: false, message: 'Not authorized: no token provided' });
  }
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id).select('-passwordHash');
    if (!user) {
      return res.status(401).json({ success: false, message: 'Not authorized: user not found' });
    }
    req.user = user;
    return next();
  } catch (err) {
    return res.status(401).json({ success: false, message: 'Not authorized: token invalid or expired' });
  }
};

/**
 * authorize — role check. Use after protect(), e.g.
 * authorize('admin', 'manager'). Employees get a 403 on manager-only routes.
 */
const authorize = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return res.status(403).json({
      success: false,
      message: `Forbidden: this route requires one of these roles: ${roles.join(', ')}`,
    });
  }
  return next();
};

module.exports = { protect, authorize };
