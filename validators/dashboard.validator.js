const { query } = require('express-validator');
const { MAX_ANALYTICS_RANGE_DAYS } = require('../config/constants');
const { isValidCalendarDate } = require('../utils/booking');

const analyticsQueryRules = [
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

module.exports = {
  analyticsQueryRules,
};
