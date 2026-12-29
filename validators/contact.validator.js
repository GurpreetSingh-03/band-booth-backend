const { body, query } = require('express-validator');
const { CONTACT_LIMITS, PAGINATION } = require('../config/constants');

const PHONE_REGEX = /^[+\d\s().-]+$/;

const normalizeOptionalPhone = (req, res, next) => {
  if (req.body && req.body.phone === undefined && req.body.phone_no !== undefined) {
    req.body.phone = req.body.phone_no;
  }
  return next();
};

const submitContactRules = [
  normalizeOptionalPhone,
  body('name')
    .isString()
    .withMessage('Name is required')
    .trim()
    .notEmpty()
    .withMessage('Name is required')
    .isLength({ max: CONTACT_LIMITS.NAME_MAX_LENGTH })
    .withMessage(`Name cannot exceed ${CONTACT_LIMITS.NAME_MAX_LENGTH} characters`),
  body('email')
    .exists({ values: 'falsy' })
    .withMessage('Valid email is required')
    .bail()
    .isString()
    .withMessage('Valid email is required')
    .trim()
    .toLowerCase()
    .isEmail()
    .withMessage('Valid email is required'),
  body('phone')
    .customSanitizer((val) => {
      if (val === undefined || val === null) return null;
      const trimmed = String(val).trim();
      return trimmed === '' ? null : trimmed;
    })
    .optional({ values: 'null' })
    .isLength({ min: 6, max: CONTACT_LIMITS.PHONE_MAX_LENGTH })
    .withMessage(`Phone number must be between 6 and ${CONTACT_LIMITS.PHONE_MAX_LENGTH} characters`)
    .matches(PHONE_REGEX)
    .withMessage('Valid phone number is required'),
  body('message')
    .isString()
    .withMessage('Message is required')
    .trim()
    .notEmpty()
    .withMessage('Message is required')
    .isLength({ max: CONTACT_LIMITS.MESSAGE_MAX_LENGTH })
    .withMessage(`Message cannot exceed ${CONTACT_LIMITS.MESSAGE_MAX_LENGTH} characters`),
];

const listContactsQueryRules = [
  query('search').optional().isString().trim(),
  query('page').optional().isInt({ min: 1 }).withMessage('page must be a positive integer').toInt(),
  query('limit')
    .optional()
    .isInt({ min: 1, max: PAGINATION.MAX_LIMIT })
    .withMessage(`limit must be between 1 and ${PAGINATION.MAX_LIMIT}`)
    .toInt(),
];

module.exports = {
  submitContactRules,
  listContactsQueryRules,
};
