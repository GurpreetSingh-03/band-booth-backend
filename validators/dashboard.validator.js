const { query } = require('express-validator');
const {
  MAX_ANALYTICS_RANGE_DAYS,
  VALID_ROOM_PRICING_MODES,
  VALID_BOOKING_SOURCES,
} = require('../config/constants');
const { isValidCalendarDate } = require('../utils/booking');

const VALID_DAY_OF_WEEK_INPUTS = [
  '0', '1', '2', '3', '4', '5', '6',
  'sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat',
  'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday',
];

const baseRangeQueryRules = [
  query('from_date')
    .optional()
    .isString()
    .trim()
    .custom((val) => {
      if (!isValidCalendarDate(val)) {
        throw new Error('Invalid from_date (YYYY-MM-DD)');
      }
      return true;
    }),
  query('to_date')
    .optional()
    .isString()
    .trim()
    .custom((val, { req }) => {
      if (!isValidCalendarDate(val)) {
        throw new Error('Invalid to_date (YYYY-MM-DD)');
      }
      if (req.query.from_date && isValidCalendarDate(String(req.query.from_date))) {
        const fromStr = String(req.query.from_date).trim();
        if (val < fromStr) {
          throw new Error('to_date must be greater than or equal to from_date');
        }
        const diffDays = (Date.parse(val) - Date.parse(fromStr)) / 86_400_000 + 1;
        if (diffDays > MAX_ANALYTICS_RANGE_DAYS) {
          throw new Error(`Date range cannot exceed ${MAX_ANALYTICS_RANGE_DAYS} days`);
        }
      }
      return true;
    }),
  query('room_id')
    .optional()
    .isInt({ min: 1 })
    .withMessage('Valid room_id is required')
    .toInt(),
];

const analyticsQueryRules = [
  ...baseRangeQueryRules,
  query('user_id')
    .optional()
    .isInt({ min: 1 })
    .withMessage('Valid user_id is required')
    .toInt(),
  query('instrument_id')
    .optional()
    .isInt({ min: 1 })
    .withMessage('Valid instrument_id is required')
    .toInt(),
  query('day_of_week')
    .optional()
    .isString()
    .trim()
    .custom((val) => {
      if (!VALID_DAY_OF_WEEK_INPUTS.includes(val.toLowerCase())) {
        throw new Error('day_of_week must be 0-6 (0=Sunday..6=Saturday) or day name (mon..sun)');
      }
      return true;
    }),
  query('pricing_mode')
    .optional()
    .isIn(VALID_ROOM_PRICING_MODES)
    .withMessage(`pricing_mode must be one of: ${VALID_ROOM_PRICING_MODES.join(', ')}`),
  query('booking_source')
    .optional()
    .isIn(VALID_BOOKING_SOURCES)
    .withMessage(`booking_source must be one of: ${VALID_BOOKING_SOURCES.join(', ')}`),
];

module.exports = {
  baseRangeQueryRules,
  analyticsQueryRules,
};
