const express = require('express');
const router = express.Router();
const {
  sendRegistrationOtp,
  verifyRegistrationOtp,
  createPassword,
  login,
} = require('../../controllers/user/auth.controller');

router.post('/signup/send-otp', sendRegistrationOtp);
router.post('/signup/verify-otp', verifyRegistrationOtp);
router.post('/signup/create-password', createPassword);
router.post('/login', login);

module.exports = router;
