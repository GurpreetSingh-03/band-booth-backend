const jwt = require('jsonwebtoken');
const User = require('../models/user.model');
const { ROLES, USER_STATUSES, HTTP_STATUS } = require('../config/constants');
const { sendError } = require('../utils/response');

const authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization || '';
    const [scheme, token] = authHeader.split(' ');

    if (scheme !== 'Bearer' || !token) {
      return sendError(res, {
        statusCode: HTTP_STATUS.UNAUTHORIZED,
        message: 'Authorization token required',
      });
    }

    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      throw new Error('JWT_SECRET is not configured');
    }

    const decoded = jwt.verify(token, jwtSecret);
    const user = await User.findById(decoded.id);

    if (!user || !user.is_verified) {
      return sendError(res, {
        statusCode: HTTP_STATUS.UNAUTHORIZED,
        message: 'Invalid or inactive account',
      });
    }

    if (user.status !== USER_STATUSES.ACTIVE) {
      return sendError(res, {
        statusCode: HTTP_STATUS.FORBIDDEN,
        message: `Account is ${user.status}. Please contact support.`,
      });
    }

    if (decoded.role && decoded.role !== user.role) {
      return sendError(res, {
        statusCode: HTTP_STATUS.FORBIDDEN,
        message: 'Access denied: role mismatch',
      });
    }

    req.user = user;
    return next();
  } catch (error) {
    return sendError(res, {
      statusCode: HTTP_STATUS.UNAUTHORIZED,
      message: 'Invalid or expired token',
    });
  }
};

const requireRole = (...allowedRoles) => (req, res, next) => {
  if (!req.user || !allowedRoles.includes(req.user.role)) {
    return sendError(res, {
      statusCode: HTTP_STATUS.FORBIDDEN,
      message: `Access denied: ${allowedRoles.join(' or ')} role required`,
    });
  }
  return next();
};

const requireUser = requireRole(ROLES.USER);
const requireAdmin = requireRole(ROLES.ADMIN);

module.exports = {
  authenticate,
  requireRole,
  requireUser,
  requireAdmin,
};
