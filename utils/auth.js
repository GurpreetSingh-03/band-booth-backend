const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/user.model');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const normalizeValidEmail = (rawEmail) => {
  const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
  return email && EMAIL_REGEX.test(email) ? email : null;
};

const signAuthToken = (user) => {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    throw new Error('JWT_SECRET is not configured');
  }

  return jwt.sign(
    { id: user.id, email: user.email, role: user.role },
    jwtSecret,
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
};

const loginWithRole = async ({ req, res, expectedRole }) => {
  try {
    const email = normalizeValidEmail(req.body?.email);
    const password = req.body?.password;

    if (!email) {
      return res.status(400).json({ success: false, message: 'Valid email is required' });
    }
    if (typeof password !== 'string' || !password) {
      return res.status(400).json({ success: false, message: 'Password is required' });
    }

    const user = await User.findByEmail(email);
    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid email or password' });
    }

    if (user.role !== expectedRole) {
      return res.status(403).json({
        success: false,
        message: `Access denied: ${expectedRole} role required`,
      });
    }

    if (!user.is_verified || !user.password) {
      return res.status(403).json({
        success: false,
        message: 'Please complete your registration first',
      });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Invalid email or password' });
    }

    const token = signAuthToken(user);

    return res.status(200).json({
      success: true,
      message: `${expectedRole === 'admin' ? 'Admin' : 'User'} login successful`,
      data: {
        token,
        user: {
          id: user.id,
          email: user.email,
          role: user.role,
        },
      },
    });
  } catch (error) {
    console.error(`loginWithRole (${expectedRole}) error:`, error);
    return res.status(500).json({ success: false, message: 'Failed to login' });
  }
};

module.exports = {
  normalizeValidEmail,
  signAuthToken,
  loginWithRole,
};
