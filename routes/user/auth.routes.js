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
} = require('../../validators/auth.validator');
const {
  sendRegistrationOtp,
  verifyRegistrationOtp,
  createPassword,
  login,
  changePassword,
} = require('../../controllers/user/auth.controller');

router.post('/signup/send-otp', sendOtpRules, validateRequest, sendRegistrationOtp);
router.post('/signup/verify-otp', verifyOtpRules, validateRequest, verifyRegistrationOtp);
router.post('/signup/create-password', createPasswordRules, validateRequest, createPassword);
router.post('/login', loginRules, validateRequest, login);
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
