const bcrypt = require('bcryptjs');
const User = require('../../models/user.model');
const OtpLog = require('../../models/otpLog.model');
const {
  ROLES,
  USER_STATUSES,
  OTP_TYPES,
  OTP_EXPIRY_MINUTES,
  BCRYPT_SALT_ROUNDS,
  HTTP_STATUS,
} = require('../../config/constants');
const { generateOtp, sendOtpEmail, sendForgotPasswordOtpEmail } = require('../../utils/email');
const { loginWithRole } = require('../../utils/auth');
const { sendSuccess, sendError } = require('../../utils/response');

// Step 1: Enter email and send registration OTP (valid for 10 minutes, user role only)
const sendRegistrationOtp = async (req, res) => {
  try {
    const { email } = req.body;
    let user = await User.findByEmail(email);

    if (user && user.role !== ROLES.USER) {
      return sendError(res, {
        statusCode: HTTP_STATUS.FORBIDDEN,
        message: 'Access denied: user role required',
      });
    }
    if (user && user.status !== USER_STATUSES.ACTIVE) {
      return sendError(res, {
        statusCode: HTTP_STATUS.FORBIDDEN,
        message: `Account is ${user.status}. Please contact support.`,
      });
    }
    if (user && user.password) {
      return sendError(res, {
        statusCode: HTTP_STATUS.CONFLICT,
        message: 'Email is already registered',
      });
    }

    if (!user) {
      user = await User.createUser(email, ROLES.USER);
    } else if (user.is_verified) {
      await User.markVerified(user.id, false);
    }

    const otp = generateOtp();

    await OtpLog.invalidatePreviousOtps(user.id, OTP_TYPES.REGISTRATION);
    await OtpLog.createOtpLog({
      userId: user.id,
      otp,
      type: OTP_TYPES.REGISTRATION,
      expiresInMinutes: OTP_EXPIRY_MINUTES,
    });

    await sendOtpEmail({ to: email, otp });

    return sendSuccess(res, {
      statusCode: HTTP_STATUS.OK,
      message: `OTP sent to email. Valid for ${OTP_EXPIRY_MINUTES} minutes.`,
    });
  } catch (error) {
    console.error('sendRegistrationOtp error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to send OTP',
    });
  }
};

// Step 2: Verify registration OTP (user role only)
const verifyRegistrationOtp = async (req, res) => {
  try {
    const { email, otp } = req.body;

    const user = await User.findByEmail(email);
    if (!user) {
      return sendError(res, { statusCode: HTTP_STATUS.NOT_FOUND, message: 'User not found' });
    }
    if (user.role !== ROLES.USER) {
      return sendError(res, {
        statusCode: HTTP_STATUS.FORBIDDEN,
        message: 'Access denied: user role required',
      });
    }
    if (user.status !== USER_STATUSES.ACTIVE) {
      return sendError(res, {
        statusCode: HTTP_STATUS.FORBIDDEN,
        message: `Account is ${user.status}. Please contact support.`,
      });
    }
    if (user.password) {
      return sendError(res, {
        statusCode: HTTP_STATUS.CONFLICT,
        message: 'Email is already registered',
      });
    }

    const otpLog = await OtpLog.findLatestUnusedOtp(user.id, OTP_TYPES.REGISTRATION);
    if (!otpLog) {
      return sendError(res, { statusCode: HTTP_STATUS.BAD_REQUEST, message: 'Invalid or expired OTP' });
    }
    if (!otpLog.is_not_expired) {
      return sendError(res, {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        message: 'OTP has expired. Please request a new one.',
      });
    }
    if (otpLog.otp !== otp) {
      return sendError(res, { statusCode: HTTP_STATUS.BAD_REQUEST, message: 'Invalid OTP' });
    }

    await OtpLog.markOtpUsed(otpLog.id);
    await User.markVerified(user.id, true);

    return sendSuccess(res, {
      statusCode: HTTP_STATUS.OK,
      message: 'OTP verified successfully',
    });
  } catch (error) {
    console.error('verifyRegistrationOtp error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to verify OTP',
    });
  }
};

// Step 3: Create password after OTP verification (user role only)
const createPassword = async (req, res) => {
  try {
    const { email, password } = req.body;

    const user = await User.findByEmail(email);
    if (!user) {
      return sendError(res, { statusCode: HTTP_STATUS.NOT_FOUND, message: 'User not found' });
    }
    if (user.role !== ROLES.USER) {
      return sendError(res, {
        statusCode: HTTP_STATUS.FORBIDDEN,
        message: 'Access denied: user role required',
      });
    }
    if (user.status !== USER_STATUSES.ACTIVE) {
      return sendError(res, {
        statusCode: HTTP_STATUS.FORBIDDEN,
        message: `Account is ${user.status}. Please contact support.`,
      });
    }
    if (user.password) {
      return sendError(res, {
        statusCode: HTTP_STATUS.CONFLICT,
        message: 'User is already registered',
      });
    }
    if (!user.is_verified) {
      return sendError(res, {
        statusCode: HTTP_STATUS.FORBIDDEN,
        message: 'Please verify your email with OTP first',
      });
    }

    const hashedPassword = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);
    await User.setPassword(user.id, hashedPassword);

    return sendSuccess(res, {
      statusCode: HTTP_STATUS.CREATED,
      message: 'User registered successfully',
      data: {
        id: user.id,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    console.error('createPassword error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to create password',
    });
  }
};

// User Login: email and password (user role only)
const login = (req, res) => loginWithRole({ req, res, expectedRole: ROLES.USER });

// User Change Password (requires authenticated user + mandatory old_password)
const changePassword = async (req, res) => {
  try {
    const { old_password, new_password } = req.body;
    const user = await User.findByIdWithPassword(req.user.id);

    if (!user) {
      return sendError(res, { statusCode: HTTP_STATUS.NOT_FOUND, message: 'User not found' });
    }
    if (user.role !== ROLES.USER) {
      return sendError(res, {
        statusCode: HTTP_STATUS.FORBIDDEN,
        message: 'Access denied: user role required',
      });
    }
    if (!user.password) {
      return sendError(res, {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        message: 'Account password is not set yet',
      });
    }

    const isMatch = await bcrypt.compare(old_password, user.password);
    if (!isMatch) {
      return sendError(res, {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        message: 'Old password is incorrect',
      });
    }

    const hashedPassword = await bcrypt.hash(new_password, BCRYPT_SALT_ROUNDS);
    await User.setPassword(user.id, hashedPassword);

    return sendSuccess(res, {
      statusCode: HTTP_STATUS.OK,
      message: 'Password changed successfully',
    });
  } catch (error) {
    console.error('user changePassword error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to change password',
    });
  }
};

// Forgot Password Step 1: Send OTP to registered customer email
const sendForgotPasswordOtp = async (req, res) => {
  try {
    const { email } = req.body;
    const user = await User.findByEmail(email);

    if (!user) {
      return sendError(res, { statusCode: HTTP_STATUS.NOT_FOUND, message: 'User not found' });
    }
    if (user.role !== ROLES.USER) {
      return sendError(res, {
        statusCode: HTTP_STATUS.FORBIDDEN,
        message: 'Access denied: user role required',
      });
    }
    if (user.status !== USER_STATUSES.ACTIVE) {
      return sendError(res, {
        statusCode: HTTP_STATUS.FORBIDDEN,
        message: `Account is ${user.status}. Please contact support.`,
      });
    }
    if (!user.is_verified || !user.password) {
      return sendError(res, {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        message: 'Account registration is not complete. Please complete signup first.',
      });
    }

    const otp = generateOtp();
    await OtpLog.invalidatePreviousOtps(user.id, OTP_TYPES.FORGOT_PASSWORD);
    await OtpLog.createOtpLog({
      userId: user.id,
      otp,
      type: OTP_TYPES.FORGOT_PASSWORD,
      expiresInMinutes: OTP_EXPIRY_MINUTES,
    });

    await sendForgotPasswordOtpEmail({ to: email, otp });

    return sendSuccess(res, {
      statusCode: HTTP_STATUS.OK,
      message: `Password reset OTP sent to email. Valid for ${OTP_EXPIRY_MINUTES} minutes.`,
    });
  } catch (error) {
    console.error('sendForgotPasswordOtp error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to send password reset OTP',
    });
  }
};

// Forgot Password Step 2: Verify OTP
const verifyForgotPasswordOtp = async (req, res) => {
  try {
    const { email, otp } = req.body;
    const user = await User.findByEmail(email);

    if (!user) {
      return sendError(res, { statusCode: HTTP_STATUS.NOT_FOUND, message: 'User not found' });
    }
    if (user.role !== ROLES.USER) {
      return sendError(res, {
        statusCode: HTTP_STATUS.FORBIDDEN,
        message: 'Access denied: user role required',
      });
    }
    if (user.status !== USER_STATUSES.ACTIVE) {
      return sendError(res, {
        statusCode: HTTP_STATUS.FORBIDDEN,
        message: `Account is ${user.status}. Please contact support.`,
      });
    }
    if (!user.is_verified || !user.password) {
      return sendError(res, {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        message: 'Account registration is not complete. Please complete signup first.',
      });
    }

    const otpLog = await OtpLog.findLatestUnusedOtp(user.id, OTP_TYPES.FORGOT_PASSWORD);
    if (!otpLog) {
      return sendError(res, {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        message: 'Invalid or expired OTP',
      });
    }
    if (!otpLog.is_not_expired) {
      return sendError(res, {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        message: 'OTP has expired. Please request a new one.',
      });
    }
    if (otpLog.otp !== otp) {
      return sendError(res, { statusCode: HTTP_STATUS.BAD_REQUEST, message: 'Invalid OTP' });
    }

    await OtpLog.markOtpVerified(otpLog.id);

    return sendSuccess(res, {
      statusCode: HTTP_STATUS.OK,
      message: 'OTP verified successfully. You may now reset your password.',
    });
  } catch (error) {
    console.error('verifyForgotPasswordOtp error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to verify OTP',
    });
  }
};

// Forgot Password Step 3: Set new password after OTP verification (also accepts otp directly)
const resetPassword = async (req, res) => {
  try {
    const { email, otp, new_password } = req.body;
    const user = await User.findByEmail(email);

    if (!user) {
      return sendError(res, { statusCode: HTTP_STATUS.NOT_FOUND, message: 'User not found' });
    }
    if (user.role !== ROLES.USER) {
      return sendError(res, {
        statusCode: HTTP_STATUS.FORBIDDEN,
        message: 'Access denied: user role required',
      });
    }
    if (user.status !== USER_STATUSES.ACTIVE) {
      return sendError(res, {
        statusCode: HTTP_STATUS.FORBIDDEN,
        message: `Account is ${user.status}. Please contact support.`,
      });
    }
    if (!user.is_verified || !user.password) {
      return sendError(res, {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        message: 'Account registration is not complete. Please complete signup first.',
      });
    }

    let otpLogToConsume = null;

    if (otp) {
      const otpLog = await OtpLog.findLatestUnusedOtp(user.id, OTP_TYPES.FORGOT_PASSWORD);
      if (!otpLog) {
        return sendError(res, {
          statusCode: HTTP_STATUS.BAD_REQUEST,
          message: 'Invalid or expired OTP',
        });
      }
      if (!otpLog.is_not_expired) {
        return sendError(res, {
          statusCode: HTTP_STATUS.BAD_REQUEST,
          message: 'OTP has expired. Please request a new one.',
        });
      }
      if (otpLog.otp !== otp) {
        return sendError(res, { statusCode: HTTP_STATUS.BAD_REQUEST, message: 'Invalid OTP' });
      }
      otpLogToConsume = otpLog;
    } else {
      const verifiedLog = await OtpLog.findLatestVerifiedOtp(user.id, OTP_TYPES.FORGOT_PASSWORD);
      if (!verifiedLog) {
        return sendError(res, {
          statusCode: HTTP_STATUS.FORBIDDEN,
          message: 'Please verify your forgot password OTP first',
        });
      }
      if (!verifiedLog.is_not_expired) {
        return sendError(res, {
          statusCode: HTTP_STATUS.BAD_REQUEST,
          message: 'Password reset session has expired. Please request a new OTP.',
        });
      }
      otpLogToConsume = verifiedLog;
    }

    const hashedPassword = await bcrypt.hash(new_password, BCRYPT_SALT_ROUNDS);
    await User.setPassword(user.id, hashedPassword);
    await OtpLog.consumeVerifiedOtp(otpLogToConsume.id);

    return sendSuccess(res, {
      statusCode: HTTP_STATUS.OK,
      message: 'Password reset successfully',
    });
  } catch (error) {
    console.error('resetPassword error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to reset password',
    });
  }
};

module.exports = {
  sendRegistrationOtp,
  verifyRegistrationOtp,
  createPassword,
  login,
  changePassword,
  sendForgotPasswordOtp,
  verifyForgotPasswordOtp,
  resetPassword,
};
