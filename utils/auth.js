const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/user.model');
const { ROLES, USER_STATUSES, DEFAULT_JWT_EXPIRES_IN, HTTP_STATUS } = require('../config/constants');
const { sendSuccess, sendError } = require('./response');

const signAuthToken = (user) => {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    throw new Error('JWT_SECRET is not configured');
  }

  return jwt.sign(
    { id: user.id, email: user.email, role: user.role },
    jwtSecret,
    { expiresIn: process.env.JWT_EXPIRES_IN || DEFAULT_JWT_EXPIRES_IN }
  );
};

const loginWithRole = async ({ req, res, expectedRole }) => {
  try {
    const { email, password } = req.body;

    const user = await User.findByEmail(email);
    if (!user) {
      return sendError(res, {
        statusCode: HTTP_STATUS.UNAUTHORIZED,
        message: 'Invalid email or password',
      });
    }

    if (user.role !== expectedRole) {
      return sendError(res, {
        statusCode: HTTP_STATUS.FORBIDDEN,
        message: `Access denied: ${expectedRole} role required`,
      });
    }

    if (!user.is_verified || !user.password) {
      return sendError(res, {
        statusCode: HTTP_STATUS.FORBIDDEN,
        message: 'Please complete your registration first',
      });
    }

    if (user.status !== USER_STATUSES.ACTIVE) {
      return sendError(res, {
        statusCode: HTTP_STATUS.FORBIDDEN,
        message: `Account is ${user.status}. Please contact support.`,
      });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return sendError(res, {
        statusCode: HTTP_STATUS.UNAUTHORIZED,
        message: 'Invalid email or password',
      });
    }

    const token = signAuthToken(user);

    return sendSuccess(res, {
      statusCode: HTTP_STATUS.OK,
      message: `${expectedRole === ROLES.ADMIN ? 'Admin' : 'User'} login successful`,
      data: {
        token,
        user: {
          id: user.id,
          email: user.email,
          role: user.role,
          status: user.status,
        },
      },
    });
  } catch (error) {
    console.error(`loginWithRole (${expectedRole}) error:`, error);
    return sendError(res, { statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR, message: 'Failed to login' });
  }
};

module.exports = {
  signAuthToken,
  loginWithRole,
};
