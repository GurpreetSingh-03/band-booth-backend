const express = require('express');
const router = express.Router();
const validateRequest = require('../../middlewares/validate.middleware');
const {
  sendOtpRules,
  verifyOtpRules,
  createPasswordRules,
  loginRules,
} = require('../../validators/auth.validator');
const {
  sendRegistrationOtp,
  verifyRegistrationOtp,
  createPassword,
  login,
} = require('../../controllers/user/auth.controller');

router.post('/signup/send-otp', sendOtpRules, validateRequest, sendRegistrationOtp);
router.post('/signup/verify-otp', verifyOtpRules, validateRequest, verifyRegistrationOtp);
router.post('/signup/create-password', createPasswordRules, validateRequest, createPassword);
router.post('/login', loginRules, validateRequest, login);

module.exports = router;
