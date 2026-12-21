const { body, param, query } = require('express-validator');
const {
  VALID_ROOM_PRICING_MODES,
  VALID_ROOM_STATUSES,
  PAGINATION,
} = require('../config/constants');
const { isValidCalendarDate } = require('../utils/booking');

const roomIdParamRules = [
  param('id')
    .isInt({ min: 1 })
    .withMessage('Valid room id is required')
    .toInt(),
];

const listRoomsQueryRules = [
  query('page').optional().isInt({ min: 1 }).withMessage('page must be a positive integer').toInt(),
  query('limit')
    .optional()
    .isInt({ min: 1, max: PAGINATION.MAX_LIMIT })
    .withMessage(`limit must be between 1 and ${PAGINATION.MAX_LIMIT}`)
    .toInt(),
  query('status').optional().isIn(VALID_ROOM_STATUSES).withMessage('Invalid status filter'),
];

const roomAvailabilityRules = [
  ...roomIdParamRules,
  query('date')
    .exists({ values: 'falsy' })
    .withMessage('Valid date query param (YYYY-MM-DD) is required')
    .isString()
    .trim()
    .custom((val) => {
      if (!isValidCalendarDate(val)) {
        throw new Error('Valid date query param (YYYY-MM-DD) is required');
      }
      return true;
    }),
];

const createRoomRules = [
  body('name')
    .isString()
    .withMessage('Room name is required')
    .trim()
    .notEmpty()
    .withMessage('Room name is required'),
  body('dimensions').optional({ values: 'null' }).isString().trim(),
  body('capacity')
    .customSanitizer((val) => (val === '' ? null : val))
    .optional({ values: 'null' })
    .isInt({ min: 1 })
    .withMessage('capacity must be a positive integer')
    .toInt(),
  body('description').optional({ values: 'null' }).isString(),
  body('included_equipment').optional({ values: 'null' }).isString(),
  body('image_url')
    .customSanitizer((val) => (val === '' ? null : val))
    .optional({ values: 'null' })
    .isString()
    .trim()
    .isLength({ max: 500 })
    .withMessage('image_url cannot exceed 500 characters'),
  body('day_price')
    .optional()
    .isFloat({ min: 0 })
    .withMessage('day_price must be a non-negative number')
    .toFloat(),
  body('night_weekend_price')
    .optional()
    .isFloat({ min: 0 })
    .withMessage('night_weekend_price must be a non-negative number')
    .toFloat(),
  body('hourly_rate')
    .customSanitizer((val) => (val === '' ? null : val))
    .optional({ values: 'null' })
    .isFloat({ min: 0 })
    .withMessage('hourly_rate must be a non-negative number')
    .toFloat(),
  body('pricing_mode')
    .optional()
    .isIn(VALID_ROOM_PRICING_MODES)
    .withMessage('Invalid pricing_mode'),
  body('status')
    .optional()
    .isIn(VALID_ROOM_STATUSES)
    .withMessage('Invalid status'),
];

const updateRoomRules = [
  ...roomIdParamRules,
  body('name')
    .optional()
    .isString()
    .withMessage('Room name cannot be empty')
    .trim()
    .notEmpty()
    .withMessage('Room name cannot be empty'),
  body('dimensions').optional({ values: 'null' }).isString().trim(),
  body('capacity')
    .customSanitizer((val) => (val === '' ? null : val))
    .optional({ values: 'null' })
    .isInt({ min: 1 })
    .withMessage('capacity must be a positive integer')
    .toInt(),
  body('description').optional({ values: 'null' }).isString(),
  body('included_equipment').optional({ values: 'null' }).isString(),
  body('image_url')
    .customSanitizer((val) => (val === '' ? null : val))
    .optional({ values: 'null' })
    .isString()
    .trim()
    .isLength({ max: 500 })
    .withMessage('image_url cannot exceed 500 characters'),
  body('day_price')
    .optional()
    .isFloat({ min: 0 })
    .withMessage('day_price must be a non-negative number')
    .toFloat(),
  body('night_weekend_price')
    .optional()
    .isFloat({ min: 0 })
    .withMessage('night_weekend_price must be a non-negative number')
    .toFloat(),
  body('hourly_rate')
    .customSanitizer((val) => (val === '' ? null : val))
    .optional({ values: 'null' })
    .isFloat({ min: 0 })
    .withMessage('hourly_rate must be a non-negative number')
    .toFloat(),
  body('pricing_mode')
    .optional()
    .isIn(VALID_ROOM_PRICING_MODES)
    .withMessage('Invalid pricing_mode'),
  body('status')
    .optional()
    .isIn(VALID_ROOM_STATUSES)
    .withMessage('Invalid status'),
];

module.exports = {
  roomIdParamRules,
  listRoomsQueryRules,
  roomAvailabilityRules,
  createRoomRules,
  updateRoomRules,
};
