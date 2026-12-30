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

const changePasswordRules = [
  body().customSanitizer((bodyObj) => {
    if (!bodyObj || typeof bodyObj !== 'object') return bodyObj;
    if (bodyObj.old_password === undefined && bodyObj.oldPassword !== undefined) {
      bodyObj.old_password = bodyObj.oldPassword;
    }
    if (bodyObj.new_password === undefined && bodyObj.newPassword !== undefined) {
      bodyObj.new_password = bodyObj.newPassword;
    }
    if (bodyObj.confirm_password === undefined && bodyObj.confirmPassword !== undefined) {
      bodyObj.confirm_password = bodyObj.confirmPassword;
    }
    return bodyObj;
  }),
  body('old_password')
    .exists({ values: 'null' })
    .withMessage('Old password is required')
    .isString()
    .withMessage('Old password is required')
    .notEmpty()
    .withMessage('Old password is required'),
  body('new_password')
    .exists({ values: 'null' })
    .withMessage(`New password must be at least ${PASSWORD_MIN_LENGTH} characters`)
    .isString()
    .withMessage(`New password must be at least ${PASSWORD_MIN_LENGTH} characters`)
    .isLength({ min: PASSWORD_MIN_LENGTH })
    .withMessage(`New password must be at least ${PASSWORD_MIN_LENGTH} characters`)
    .custom((val, { req }) => {
      if (val === req.body.old_password) {
        throw new Error('New password must be different from old password');
      }
      return true;
    }),
  body('confirm_password')
    .optional()
    .custom((val, { req }) => {
      if (val !== req.body.new_password) {
        throw new Error('Passwords do not match');
      }
      return true;
    }),
];

const resetPasswordRules = [
  body().customSanitizer((bodyObj) => {
    if (!bodyObj || typeof bodyObj !== 'object') return bodyObj;
    if (bodyObj.new_password === undefined) {
      if (bodyObj.newPassword !== undefined) bodyObj.new_password = bodyObj.newPassword;
      else if (bodyObj.password !== undefined) bodyObj.new_password = bodyObj.password;
    }
    if (bodyObj.confirm_password === undefined) {
      if (bodyObj.confirmPassword !== undefined) bodyObj.confirm_password = bodyObj.confirmPassword;
    }
    return bodyObj;
  }),
  emailRule(),
  body('otp')
    .optional()
    .customSanitizer((val) => (val !== undefined && val !== null ? String(val).trim() : ''))
    .notEmpty()
    .withMessage('OTP cannot be empty'),
  body('new_password')
    .exists({ values: 'null' })
    .withMessage(`New password must be at least ${PASSWORD_MIN_LENGTH} characters`)
    .isString()
    .withMessage(`New password must be at least ${PASSWORD_MIN_LENGTH} characters`)
    .isLength({ min: PASSWORD_MIN_LENGTH })
    .withMessage(`New password must be at least ${PASSWORD_MIN_LENGTH} characters`),
  body('confirm_password')
    .optional()
    .custom((val, { req }) => {
      if (val !== req.body.new_password) {
        throw new Error('Passwords do not match');
      }
      return true;
    }),
];

module.exports = {
  sendOtpRules,
  verifyOtpRules,
  createPasswordRules,
  loginRules,
  changePasswordRules,
  resetPasswordRules,
};
