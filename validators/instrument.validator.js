const { body, param, query } = require('express-validator');
const {
  VALID_INSTRUMENT_STATUSES,
  MIN_BOOKING_HOUR,
  MAX_BOOKING_END_HOUR,
  PAGINATION,
} = require('../config/constants');
const { isValidCalendarDate, parseWholeHour } = require('../utils/booking');

const instrumentIdParamRules = [
  param('id')
    .isInt({ min: 1 })
    .withMessage('Valid instrument id is required')
    .toInt(),
];

const paginationQueryRules = [
  query('page').optional().isInt({ min: 1 }).withMessage('page must be a positive integer').toInt(),
  query('limit')
    .optional()
    .isInt({ min: 1, max: PAGINATION.MAX_LIMIT })
    .withMessage(`limit must be between 1 and ${PAGINATION.MAX_LIMIT}`)
    .toInt(),
];

const validateSlotQueryPair = (required = false) => [
  query('date').custom((val, { req }) => {
    const hasAny = Boolean(val || req.query.start_time || req.query.end_time);
    if (!hasAny && !required) return true;
    if (!val || !isValidCalendarDate(String(val).trim())) {
      throw new Error('Valid booking_date (YYYY-MM-DD) is required');
    }
    return true;
  }),
  query('start_time').custom((val, { req }) => {
    const hasAny = Boolean(req.query.date || val || req.query.end_time);
    if (!hasAny && !required) return true;
    const startHour = parseWholeHour(typeof val === 'string' ? val : '');
    if (startHour === null || startHour >= MAX_BOOKING_END_HOUR) {
      throw new Error('Valid whole-hour start_time (e.g. 10:00) is required');
    }
    return true;
  }),
  query('end_time').custom((val, { req }) => {
    const hasAny = Boolean(req.query.date || req.query.start_time || val);
    if (!hasAny && !required) return true;
    const endHour = parseWholeHour(typeof val === 'string' ? val : '');
    if (endHour === null || endHour <= MIN_BOOKING_HOUR || endHour > MAX_BOOKING_END_HOUR) {
      throw new Error('Valid whole-hour end_time (e.g. 12:00) is required');
    }
    const startHour = parseWholeHour(typeof req.query.start_time === 'string' ? req.query.start_time : '');
    if (startHour !== null && endHour <= startHour) {
      throw new Error('end_time must be at least 1 hour after start_time');
    }
    return true;
  }),
  query('category').optional().isString().trim().toLowerCase(),
  ...paginationQueryRules,
];

const adminListInstrumentsRules = validateSlotQueryPair(false);
const userAvailableInstrumentsRules = validateSlotQueryPair(true);
const userListInstrumentsRules = [
  query('category').optional().isString().trim().toLowerCase(),
  ...paginationQueryRules,
];

const createInstrumentRules = [
  body('name')
    .isString()
    .withMessage('Instrument name is required')
    .trim()
    .notEmpty()
    .withMessage('Instrument name is required'),
  body('category')
    .optional()
    .isString()
    .trim()
    .notEmpty()
    .withMessage('Category cannot be empty')
    .toLowerCase(),
  body('description').optional({ values: 'null' }).isString(),
  body('image_url')
    .customSanitizer((val) => (val === '' ? null : val))
    .optional({ values: 'null' })
    .isString()
    .trim()
    .isLength({ max: 500 })
    .withMessage('image_url cannot exceed 500 characters'),
  body('total_quantity')
    .optional()
    .isInt({ min: 0 })
    .withMessage('total_quantity must be a non-negative integer')
    .toInt(),
  body('maintenance_quantity')
    .optional()
    .isInt({ min: 0 })
    .withMessage('maintenance_quantity must be a non-negative integer')
    .toInt()
    .custom((val, { req }) => {
      const total = req.body.total_quantity !== undefined ? Number(req.body.total_quantity) : 0;
      if (Number.isInteger(total) && val > total) {
        throw new Error('maintenance_quantity must be between 0 and total_quantity');
      }
      return true;
    }),
  body('price')
    .optional()
    .isFloat({ min: 0 })
    .withMessage('price must be a non-negative number')
    .toFloat(),
  body('status')
    .optional()
    .isIn(VALID_INSTRUMENT_STATUSES)
    .withMessage('Invalid status'),
];

const updateInstrumentRules = [
  ...instrumentIdParamRules,
  body('name')
    .optional()
    .isString()
    .withMessage('Instrument name cannot be empty')
    .trim()
    .notEmpty()
    .withMessage('Instrument name cannot be empty'),
  body('category')
    .optional()
    .isString()
    .withMessage('Category cannot be empty')
    .trim()
    .notEmpty()
    .withMessage('Category cannot be empty')
    .toLowerCase(),
  body('description').optional({ values: 'null' }).isString(),
  body('image_url')
    .customSanitizer((val) => (val === '' ? null : val))
    .optional({ values: 'null' })
    .isString()
    .trim()
    .isLength({ max: 500 })
    .withMessage('image_url cannot exceed 500 characters'),
  body('total_quantity')
    .optional()
    .isInt({ min: 0 })
    .withMessage('total_quantity must be a non-negative integer')
    .toInt(),
  body('maintenance_quantity')
    .optional()
    .isInt({ min: 0 })
    .withMessage('maintenance_quantity must be a non-negative integer')
    .toInt(),
  body('price')
    .optional()
    .isFloat({ min: 0 })
    .withMessage('price must be a non-negative number')
    .toFloat(),
  body('status')
    .optional()
    .isIn(VALID_INSTRUMENT_STATUSES)
    .withMessage('Invalid status'),
];

const adjustStockRules = [
  ...instrumentIdParamRules,
  body('add_quantity')
    .optional()
    .isInt()
    .withMessage('add_quantity must be an integer')
    .toInt(),
  body('total_quantity')
    .optional()
    .isInt({ min: 0 })
    .withMessage('total_quantity must be a non-negative integer')
    .toInt(),
  body('maintenance_quantity')
    .optional()
    .isInt({ min: 0 })
    .withMessage('maintenance_quantity must be a non-negative integer')
    .toInt(),
];

module.exports = {
  instrumentIdParamRules,
  adminListInstrumentsRules,
  userListInstrumentsRules,
  userAvailableInstrumentsRules,
  createInstrumentRules,
  updateInstrumentRules,
  adjustStockRules,
};
