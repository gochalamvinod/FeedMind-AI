const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { getJwtSecret } = require('../config/jwtSecret');

/**
 * Protect routes by verifying JWT Bearer token and hydrating req.user.
 */
async function protect(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required: missing Bearer token' });
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(401).json({ error: 'Authentication required: empty token' });
    }

    const decoded = jwt.verify(token, getJwtSecret());
    const userId = decoded.id || decoded._id || decoded.sub;
    if (!userId) {
      return res.status(401).json({ error: 'Invalid authentication token payload' });
    }

    const user = await User.findById(userId);
    if (!user) {
      return res.status(401).json({ error: 'User account no longer exists' });
    }

    req.user = {
      id: user._id.toString(),
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      followedTopics: Array.isArray(user.followedTopics) ? user.followedTopics : [],
    };
    return next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired authentication token' });
  }
}

/**
 * Restrict route access to specific user roles (e.g., 'admin').
 */
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden: insufficient permissions' });
    }
    return next();
  };
}

module.exports = {
  protect,
  requireRole,
  requireAdmin: requireRole('admin'),
};
