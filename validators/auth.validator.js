const { body } = require('express-validator');
const { PASSWORD_MIN_LENGTH } = require('../config/constants');

const emailRule = () =>
  body('email')
    .exists({ values: 'falsy' })
    .withMessage('Valid email is required')
    .bail()
    .isString()
    .withMessage('Valid email is required')
    .trim()
    .toLowerCase()
    .isEmail()
    .withMessage('Valid email is required');

const sendOtpRules = [emailRule()];

const verifyOtpRules = [
  emailRule(),
  body('otp')
    .exists({ values: 'null' })
    .withMessage('OTP is required')
    .customSanitizer((val) => (val !== undefined && val !== null ? String(val).trim() : ''))
    .notEmpty()
    .withMessage('OTP is required'),
];

const createPasswordRules = [
  emailRule(),
  body('password')
    .isString()
    .withMessage(`Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
    .isLength({ min: PASSWORD_MIN_LENGTH })
    .withMessage(`Password must be at least ${PASSWORD_MIN_LENGTH} characters`),
  body('confirmPassword')
    .optional()
    .custom((val, { req }) => {
      if (val !== req.body.password) {
        throw new Error('Passwords do not match');
      }
      return true;
    }),
];

const loginRules = [
  emailRule(),
  body('password')
    .isString()
    .withMessage('Password is required')
    .notEmpty()
    .withMessage('Password is required'),
];

module.exports = {
  sendOtpRules,
  verifyOtpRules,
  createPasswordRules,
  loginRules,
};
