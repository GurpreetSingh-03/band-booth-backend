const express = require('express');
const router = express.Router();
const { authenticate, requireUser } = require('../../middlewares/auth.middleware');
const validateRequest = require('../../middlewares/validate.middleware');
const {
  sendOtpRules,
  verifyOtpRules,
  createPasswordRules,
  loginRules,
  changePasswordRules,
  resetPasswordRules,
} = require('../../validators/auth.validator');
const {
  sendRegistrationOtp,
  verifyRegistrationOtp,
  createPassword,
  login,
  changePassword,
  sendForgotPasswordOtp,
  verifyForgotPasswordOtp,
  resetPassword,
} = require('../../controllers/user/auth.controller');

router.post('/signup/send-otp', sendOtpRules, validateRequest, sendRegistrationOtp);
router.post('/signup/verify-otp', verifyOtpRules, validateRequest, verifyRegistrationOtp);
router.post('/signup/create-password', createPasswordRules, validateRequest, createPassword);
router.post('/login', loginRules, validateRequest, login);
router.post('/forgot-password/send-otp', sendOtpRules, validateRequest, sendForgotPasswordOtp);
router.post('/forgot-password/verify-otp', verifyOtpRules, validateRequest, verifyForgotPasswordOtp);
router.post('/forgot-password/reset-password', resetPasswordRules, validateRequest, resetPassword);
router.patch(
  '/change-password',
  authenticate,
  requireUser,
  changePasswordRules,
  validateRequest,
  changePassword
);
router.post(
  '/change-password',
  authenticate,
  requireUser,
  changePasswordRules,
  validateRequest,
  changePassword
);

module.exports = router;
