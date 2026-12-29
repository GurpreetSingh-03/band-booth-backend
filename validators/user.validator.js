const { body, param, query } = require('express-validator');
const { VALID_USER_STATUSES, PAGINATION } = require('../config/constants');

const VALID_CUSTOMER_SORT_FIELDS = [
  'created_at',
  'email',
  'bookings_count',
  'total_booked_value',
  'net_collected',
  'last_booking_date',
];

const listCustomersQueryRules = [
  query('search').optional().isString().trim().isLength({ max: 150 }).withMessage('search max length is 150'),
  query('status')
    .optional()
    .isIn(VALID_USER_STATUSES)
    .withMessage(`status must be one of: ${VALID_USER_STATUSES.join(', ')}`),
  query('is_verified')
    .optional()
    .isIn(['true', 'false', '1', '0'])
    .withMessage('is_verified must be a boolean'),
  query('sort_by')
    .optional()
    .isIn(VALID_CUSTOMER_SORT_FIELDS)
    .withMessage(`sort_by must be one of: ${VALID_CUSTOMER_SORT_FIELDS.join(', ')}`),
  query('sort_order')
    .optional()
    .isIn(['asc', 'desc', 'ASC', 'DESC'])
    .withMessage('sort_order must be asc or desc'),
  query('page').optional().isInt({ min: 1 }).withMessage('page must be a positive integer').toInt(),
  query('limit')
    .optional()
    .isInt({ min: 1, max: PAGINATION.MAX_LIMIT })
    .withMessage(`limit must be between 1 and ${PAGINATION.MAX_LIMIT}`)
    .toInt(),
];

const userIdParamRules = [
  param('id')
    .isInt({ min: 1 })
    .withMessage('Valid user id is required')
    .toInt(),
];

const flagUserRules = [
  ...userIdParamRules,
  body('status')
    .optional()
    .isIn(VALID_USER_STATUSES)
    .withMessage(`status must be one of: ${VALID_USER_STATUSES.join(', ')}`),
];

module.exports = {
  userIdParamRules,
  flagUserRules,
  listCustomersQueryRules,
};
