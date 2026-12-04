const jwt = require('jsonwebtoken');
const User = require('../models/User');
const env = require('../config/env');
const { getJwtSecret } = require('../config/jwtSecret');

function signToken(user) {
  return jwt.sign(
    { id: user._id.toString(), email: user.email, role: user.role },
    getJwtSecret(),
    { expiresIn: env.jwtExpire }
  );
}

async function register(req, res, next) {
  try {
    const { name, email, password, role, followedTopics, adminInviteCode } = req.body || {};

    if (!name || !String(name).trim() || !email || !String(email).trim() || !password) {
      return res.status(400).json({ error: 'Name, email, and password are required' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    let resolvedRole = 'reader';
    if (role === 'admin') {
      const configuredInvite = process.env.ADMIN_INVITE_CODE;
      if (!configuredInvite || adminInviteCode !== configuredInvite) {
        return res.status(403).json({
          error: 'Forbidden: valid admin invite code is required to register an admin account',
        });
      }
      resolvedRole = 'admin';
    } else if (role && role !== 'reader') {
      return res.status(400).json({ error: 'Role must be either reader or admin' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }

    const user = await User.create({
      name: String(name).trim(),
      email: normalizedEmail,
      password: String(password),
      role: resolvedRole,
      followedTopics: Array.isArray(followedTopics) ? followedTopics : [],
    });

    const token = signToken(user);
    return res.status(201).json({
      token,
      user: user.toSafeJSON(),
    });
  } catch (err) {
    return next(err);
  }
}

async function login(req, res, next) {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash');
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const isMatch = await user.comparePassword(String(password));
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const token = signToken(user);
    return res.status(200).json({
      token,
      user: user.toSafeJSON(),
    });
  } catch (err) {
    return next(err);
  }
}

async function getMe(req, res, next) {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    return res.status(200).json({ user: user.toSafeJSON() });
  } catch (err) {
    return next(err);
  }
}

async function updatePreferences(req, res, next) {
  try {
    const { followedTopics } = req.body || {};
    if (!Array.isArray(followedTopics)) {
      return res.status(400).json({ error: 'followedTopics must be an array of topic strings' });
    }

    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    user.followedTopics = followedTopics;
    await user.save();

    return res.status(200).json({ user: user.toSafeJSON() });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  register,
  login,
  getMe,
  updatePreferences,
};
