const { body, param, query } = require('express-validator');
const {
  VALID_CLOSURE_SCOPES,
  CLOSURE_LIMITS,
  MIN_BOOKING_HOUR,
  MAX_BOOKING_END_HOUR,
  PAGINATION,
} = require('../config/constants');
const { isValidCalendarDate, parseWholeHour, formatHourTime } = require('../utils/booking');

const closureIdParamRules = [
  param('id')
    .isInt({ min: 1 })
    .withMessage('Valid closure id is required')
    .toInt(),
];

const listClosuresQueryRules = [
  query('room_id').optional().isInt({ min: 1 }).withMessage('Invalid room_id').toInt(),
  query('scope')
    .optional()
    .isIn(VALID_CLOSURE_SCOPES)
    .withMessage(`scope must be one of: ${VALID_CLOSURE_SCOPES.join(', ')}`),
  query('from_date')
    .optional()
    .isString()
    .trim()
    .custom((val) => {
      if (!isValidCalendarDate(val)) throw new Error('Invalid from_date (YYYY-MM-DD)');
      return true;
    }),
  query('to_date')
    .optional()
    .isString()
    .trim()
    .custom((val, { req }) => {
      if (!isValidCalendarDate(val)) throw new Error('Invalid to_date (YYYY-MM-DD)');
      if (req.query.from_date && val < String(req.query.from_date).trim()) {
        throw new Error('to_date must be greater than or equal to from_date');
      }
      return true;
    }),
  query('upcoming').optional().isIn(['true', 'false']).withMessage('upcoming must be true or false'),
  query('page').optional().isInt({ min: 1 }).withMessage('page must be a positive integer').toInt(),
  query('limit')
    .optional()
    .isInt({ min: 1, max: PAGINATION.MAX_LIMIT })
    .withMessage(`limit must be between 1 and ${PAGINATION.MAX_LIMIT}`)
    .toInt(),
];

const createClosureRules = [
  body().customSanitizer((bodyObj) => {
    if (!bodyObj || typeof bodyObj !== 'object') return bodyObj;
    if (!bodyObj.start_date && bodyObj.date) {
      bodyObj.start_date = bodyObj.date;
    }
    if (!bodyObj.end_date && bodyObj.start_date) {
      bodyObj.end_date = bodyObj.start_date;
    }
    return bodyObj;
  }),
  body('room_id')
    .customSanitizer((val) => (val === '' ? null : val))
    .optional({ values: 'null' })
    .isInt({ min: 1 })
    .withMessage('Valid room_id is required')
    .toInt(),
  body('start_date')
    .isString()
    .withMessage('Valid start_date (YYYY-MM-DD) is required')
    .trim()
    .custom((val) => {
      if (!isValidCalendarDate(val)) {
        throw new Error('Valid start_date (YYYY-MM-DD) is required');
      }
      return true;
    }),
  body('end_date')
    .isString()
    .withMessage('Valid end_date (YYYY-MM-DD) is required')
    .trim()
    .custom((val, { req }) => {
      if (!isValidCalendarDate(val)) {
        throw new Error('Valid end_date (YYYY-MM-DD) is required');
      }
      if (req.body.start_date && isValidCalendarDate(String(req.body.start_date).trim())) {
        if (val < String(req.body.start_date).trim()) {
          throw new Error('end_date must be greater than or equal to start_date');
        }
      }
      return true;
    }),
  body('start_time')
    .customSanitizer((val) => (val === '' ? null : val))
    .optional({ values: 'null' })
    .isString()
    .trim()
    .custom((val, { req }) => {
      if (!req.body.end_time) {
        throw new Error('end_time is required when start_time is provided');
      }
      const startHour = parseWholeHour(val);
      if (startHour === null || startHour >= MAX_BOOKING_END_HOUR) {
        throw new Error('Valid whole-hour start_time (e.g. 10:00) is required');
      }
      req.body.start_time = formatHourTime(startHour);
      return true;
    }),
  body('end_time')
    .customSanitizer((val) => (val === '' ? null : val))
    .optional({ values: 'null' })
    .isString()
    .trim()
    .custom((val, { req }) => {
      if (!req.body.start_time) {
        throw new Error('start_time is required when end_time is provided');
      }
      const endHour = parseWholeHour(val);
      if (endHour === null || endHour <= MIN_BOOKING_HOUR || endHour > MAX_BOOKING_END_HOUR) {
        throw new Error('Valid whole-hour end_time (e.g. 18:00) is required');
      }
      const startHour = parseWholeHour(String(req.body.start_time));
      if (startHour !== null && endHour <= startHour) {
        throw new Error('end_time must be at least 1 hour after start_time');
      }
      req.body.end_time = formatHourTime(endHour);
      return true;
    }),
  body('reason')
    .isString()
    .withMessage('reason is required')
    .trim()
    .notEmpty()
    .withMessage('reason is required')
    .isLength({ max: CLOSURE_LIMITS.REASON_MAX_LENGTH })
    .withMessage(`reason cannot exceed ${CLOSURE_LIMITS.REASON_MAX_LENGTH} characters`),
];

module.exports = {
  closureIdParamRules,
  listClosuresQueryRules,
  createClosureRules,
};
