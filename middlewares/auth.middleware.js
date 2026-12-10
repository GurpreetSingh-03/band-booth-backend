const jwt = require('jsonwebtoken');
const User = require('../models/user.model');

const authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization || '';
    const [scheme, token] = authHeader.split(' ');

    if (scheme !== 'Bearer' || !token) {
      return res.status(401).json({ success: false, message: 'Authorization token required' });
    }

    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      throw new Error('JWT_SECRET is not configured');
    }

    const decoded = jwt.verify(token, jwtSecret);
    const user = await User.findById(decoded.id);

    if (!user || !user.is_verified) {
      return res.status(401).json({ success: false, message: 'Invalid or inactive account' });
    }

    if (decoded.role && decoded.role !== user.role) {
      return res.status(403).json({ success: false, message: 'Access denied: role mismatch' });
    }

    req.user = user;
    return next();
  } catch (error) {
    return res.status(401).json({ success: false, message: 'Invalid or expired token' });
  }
};

const requireRole = (...allowedRoles) => (req, res, next) => {
  if (!req.user || !allowedRoles.includes(req.user.role)) {
    return res.status(403).json({
      success: false,
      message: `Access denied: ${allowedRoles.join(' or ')} role required`,
    });
  }
  return next();
};

const requireUser = requireRole('user');
const requireAdmin = requireRole('admin');

module.exports = {
  authenticate,
  requireRole,
  requireUser,
  requireAdmin,
};
