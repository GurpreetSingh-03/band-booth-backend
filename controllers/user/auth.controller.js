const bcrypt = require('bcryptjs');
const User = require('../../models/user.model');
const OtpLog = require('../../models/otpLog.model');
const { generateOtp, sendOtpEmail } = require('../../utils/email');
const { normalizeValidEmail, loginWithRole } = require('../../utils/auth');

const OTP_EXPIRY_MINUTES = 10;

// Step 1: Enter email and send registration OTP (valid for 10 minutes, user role only)
const sendRegistrationOtp = async (req, res) => {
  try {
    const email = normalizeValidEmail(req.body?.email);
    if (!email) {
      return res.status(400).json({ success: false, message: 'Valid email is required' });
    }

    let user = await User.findByEmail(email);

    if (user && user.role !== 'user') {
      return res.status(403).json({ success: false, message: 'Access denied: user role required' });
    }

    if (user && user.password) {
      return res.status(409).json({ success: false, message: 'Email is already registered' });
    }

    if (!user) {
      user = await User.createUser(email, 'user');
    } else if (user.is_verified) {
      await User.markVerified(user.id, false);
    }

    const otp = generateOtp();

    await OtpLog.invalidatePreviousOtps(user.id, 'registration');
    await OtpLog.createOtpLog({
      userId: user.id,
      otp,
      type: 'registration',
      expiresInMinutes: OTP_EXPIRY_MINUTES,
    });

    await sendOtpEmail({ to: email, otp });

    return res.status(200).json({
      success: true,
      message: 'OTP sent to email. Valid for 10 minutes.',
    });
  } catch (error) {
    console.error('sendRegistrationOtp error:', error);
    return res.status(500).json({ success: false, message: 'Failed to send OTP' });
  }
};

// Step 2: Verify registration OTP (user role only)
const verifyRegistrationOtp = async (req, res) => {
  try {
    const email = normalizeValidEmail(req.body?.email);
    const rawOtp = req.body?.otp;
    const otp = rawOtp !== undefined && rawOtp !== null ? String(rawOtp).trim() : '';

    if (!email) {
      return res.status(400).json({ success: false, message: 'Valid email is required' });
    }
    if (!otp) {
      return res.status(400).json({ success: false, message: 'OTP is required' });
    }

    const user = await User.findByEmail(email);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    if (user.role !== 'user') {
      return res.status(403).json({ success: false, message: 'Access denied: user role required' });
    }
    if (user.password) {
      return res.status(409).json({ success: false, message: 'Email is already registered' });
    }

    const otpLog = await OtpLog.findLatestUnusedOtp(user.id, 'registration');
    if (!otpLog) {
      return res.status(400).json({ success: false, message: 'Invalid or expired OTP' });
    }
    if (!otpLog.is_not_expired) {
      return res.status(400).json({ success: false, message: 'OTP has expired. Please request a new one.' });
    }
    if (otpLog.otp !== otp) {
      return res.status(400).json({ success: false, message: 'Invalid OTP' });
    }

    await OtpLog.markOtpUsed(otpLog.id);
    await User.markVerified(user.id, true);

    return res.status(200).json({
      success: true,
      message: 'OTP verified successfully',
    });
  } catch (error) {
    console.error('verifyRegistrationOtp error:', error);
    return res.status(500).json({ success: false, message: 'Failed to verify OTP' });
  }
};

// Step 3: Create password after OTP verification (user role only)
const createPassword = async (req, res) => {
  try {
    const email = normalizeValidEmail(req.body?.email);
    const password = req.body?.password;
    const confirmPassword = req.body?.confirmPassword;

    if (!email) {
      return res.status(400).json({ success: false, message: 'Valid email is required' });
    }
    if (typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters' });
    }
    if (confirmPassword !== undefined && password !== confirmPassword) {
      return res.status(400).json({ success: false, message: 'Passwords do not match' });
    }

    const user = await User.findByEmail(email);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    if (user.role !== 'user') {
      return res.status(403).json({ success: false, message: 'Access denied: user role required' });
    }
    if (user.password) {
      return res.status(409).json({ success: false, message: 'User is already registered' });
    }
    if (!user.is_verified) {
      return res.status(403).json({ success: false, message: 'Please verify your email with OTP first' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    await User.setPassword(user.id, hashedPassword);

    return res.status(201).json({
      success: true,
      message: 'User registered successfully',
      data: {
        id: user.id,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    console.error('createPassword error:', error);
    return res.status(500).json({ success: false, message: 'Failed to create password' });
  }
};

// User Login: email and password (user role only)
const login = (req, res) => loginWithRole({ req, res, expectedRole: 'user' });

module.exports = {
  sendRegistrationOtp,
  verifyRegistrationOtp,
  createPassword,
  login,
};
