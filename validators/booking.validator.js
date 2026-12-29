const { body, param, query } = require('express-validator');
const {
  VALID_BOOKING_STATUSES,
  ACTIVE_BOOKING_STATUSES,
  VALID_PAYMENT_STATUSES,
  VALID_BOOKING_SOURCES,
  BOOKING_SOURCES,
  MIN_BOOKING_HOUR,
  MAX_BOOKING_END_HOUR,
  BOOKING_NOTES_MAX_LENGTH,
  CANCELLATION_REASON_MAX_LENGTH,
  PAYMENT_NOTES_MAX_LENGTH,
  PAYMENT_METHOD_MAX_LENGTH,
  CONTACT_LIMITS,
  PAGINATION,
} = require('../config/constants');
const {
  isValidCalendarDate,
  parseWholeHour,
  getStudioTodayDate,
  getStudioCurrentHour,
} = require('../utils/booking');

const bookingIdParamRules = [
  param('id')
    .isInt({ min: 1 })
    .withMessage('Valid booking id is required')
    .toInt(),
];

const slotBodyRules = (allowPast = false) => [
  body('room_id')
    .isInt({ min: 1 })
    .withMessage('Valid room_id is required')
    .toInt(),
  body('booking_date')
    .isString()
    .withMessage('Valid booking_date (YYYY-MM-DD) is required')
    .trim()
    .custom((val) => {
      if (!isValidCalendarDate(val)) {
        throw new Error('Valid booking_date (YYYY-MM-DD) is required');
      }
      if (!allowPast && val < getStudioTodayDate()) {
        throw new Error('Cannot book a date in the past');
      }
      return true;
    }),
  body('start_time')
    .isString()
    .withMessage('Valid whole-hour start_time (e.g. 10:00) is required')
    .trim()
    .custom((val, { req }) => {
      const startHour = parseWholeHour(val);
      if (startHour === null || startHour >= MAX_BOOKING_END_HOUR) {
        throw new Error('Valid whole-hour start_time (e.g. 10:00) is required');
      }
      if (!allowPast && req.body.booking_date === getStudioTodayDate()) {
        if (startHour <= getStudioCurrentHour()) {
          throw new Error('Cannot book a time slot that has already started or passed');
        }
      }
      return true;
    }),
  body('end_time')
    .isString()
    .withMessage('Valid whole-hour end_time (e.g. 12:00) is required')
    .trim()
    .custom((val, { req }) => {
      const endHour = parseWholeHour(val);
      if (endHour === null || endHour <= MIN_BOOKING_HOUR || endHour > MAX_BOOKING_END_HOUR) {
        throw new Error('Valid whole-hour end_time (e.g. 12:00) is required');
      }
      const startHour = parseWholeHour(typeof req.body.start_time === 'string' ? req.body.start_time : '');
      if (startHour !== null && endHour <= startHour) {
        throw new Error('end_time must be at least 1 hour after start_time');
      }
      return true;
    }),
  body('instruments')
    .optional()
    .isArray()
    .withMessage('instruments must be an array'),
  body('instruments.*.instrument_id')
    .isInt({ min: 1 })
    .withMessage('Each instrument must have a valid instrument_id')
    .toInt(),
  body('instruments.*.quantity')
    .optional()
    .isInt({ min: 1 })
    .withMessage('Each instrument quantity must be a positive integer')
    .toInt(),
  body('notes')
    .optional({ values: 'null' })
    .isString()
    .trim()
    .isLength({ max: BOOKING_NOTES_MAX_LENGTH })
    .withMessage(`notes cannot exceed ${BOOKING_NOTES_MAX_LENGTH} characters`),
];

const createUserBookingRules = slotBodyRules(false);

const createAdminBookingRules = [
  ...slotBodyRules(true),
  body('user_id')
    .optional({ values: 'null' })
    .isInt({ min: 1 })
    .withMessage('Valid user_id is required')
    .toInt(),
  body('booking_source')
    .optional()
    .isIn([BOOKING_SOURCES.WALK_IN, BOOKING_SOURCES.ADMIN])
    .withMessage('booking_source must be walk_in or admin'),
  body('customer_name')
    .optional({ values: 'null' })
    .isString()
    .trim()
    .isLength({ max: CONTACT_LIMITS.NAME_MAX_LENGTH })
    .withMessage(`customer_name cannot exceed ${CONTACT_LIMITS.NAME_MAX_LENGTH} characters`),
  body('customer_email')
    .optional({ values: 'null' })
    .isString()
    .trim()
    .toLowerCase()
    .isEmail()
    .withMessage('Valid customer_email is required'),
  body('customer_phone')
    .optional({ values: 'null' })
    .isString()
    .trim()
    .isLength({ max: CONTACT_LIMITS.PHONE_MAX_LENGTH })
    .withMessage(`customer_phone cannot exceed ${CONTACT_LIMITS.PHONE_MAX_LENGTH} characters`),
  body('status')
    .optional()
    .isIn(ACTIVE_BOOKING_STATUSES)
    .withMessage(`Initial status must be ${ACTIVE_BOOKING_STATUSES.join(' or ')}`),
  body('payment_status')
    .optional()
    .isIn(VALID_PAYMENT_STATUSES)
    .withMessage('Invalid payment_status'),
  body('paid_amount')
    .optional()
    .isFloat({ min: 0 })
    .withMessage('paid_amount must be a non-negative number')
    .toFloat(),
  body('payment_method')
    .optional({ values: 'null' })
    .isString()
    .trim()
    .isLength({ max: PAYMENT_METHOD_MAX_LENGTH })
    .withMessage(`payment_method cannot exceed ${PAYMENT_METHOD_MAX_LENGTH} characters`),
  body('payment_notes')
    .optional({ values: 'null' })
    .isString()
    .trim()
    .isLength({ max: PAYMENT_NOTES_MAX_LENGTH })
    .withMessage(`payment_notes cannot exceed ${PAYMENT_NOTES_MAX_LENGTH} characters`),
];

const listBookingsQueryRules = [
  query('search')
    .optional()
    .isString()
    .trim()
    .isLength({ max: 150 })
    .withMessage('search cannot exceed 150 characters'),
  query('room_id').optional().isInt({ min: 1 }).withMessage('Invalid room_id').toInt(),
  query('user_id').optional().isInt({ min: 1 }).withMessage('Invalid user_id').toInt(),
  query('date')
    .optional()
    .isString()
    .trim()
    .custom((val) => {
      if (!isValidCalendarDate(val)) throw new Error('Invalid date (YYYY-MM-DD)');
      return true;
    }),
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
    .custom((val) => {
      if (!isValidCalendarDate(val)) throw new Error('Invalid to_date (YYYY-MM-DD)');
      return true;
    }),
  query('status').optional().isIn(VALID_BOOKING_STATUSES).withMessage('Invalid status filter'),
  query('payment_status').optional().isIn(VALID_PAYMENT_STATUSES).withMessage('Invalid payment_status filter'),
  query('booking_source').optional().isIn(VALID_BOOKING_SOURCES).withMessage('Invalid booking_source filter'),
  query('upcoming').optional().isIn(['true', 'false']).withMessage('upcoming must be true or false'),
  query('page').optional().isInt({ min: 1 }).withMessage('page must be a positive integer').toInt(),
  query('limit')
    .optional()
    .isInt({ min: 1, max: PAGINATION.MAX_LIMIT })
    .withMessage(`limit must be between 1 and ${PAGINATION.MAX_LIMIT}`)
    .toInt(),
];

const exportBookingsQueryRules = [
  ...listBookingsQueryRules,
  query('format').optional().isIn(['json', 'csv']).withMessage('format must be json or csv'),
];

const cancelUserBookingRules = [
  ...bookingIdParamRules,
  body('reason')
    .optional({ values: 'null' })
    .isString()
    .trim()
    .isLength({ max: CANCELLATION_REASON_MAX_LENGTH })
    .withMessage(`reason cannot exceed ${CANCELLATION_REASON_MAX_LENGTH} characters`),
];

const updateBookingStatusRules = [
  ...bookingIdParamRules,
  body('status')
    .isIn(VALID_BOOKING_STATUSES)
    .withMessage('Invalid booking status'),
  body('cancellation_reason')
    .optional({ values: 'null' })
    .isString()
    .trim()
    .isLength({ max: CANCELLATION_REASON_MAX_LENGTH })
    .withMessage(`cancellation_reason cannot exceed ${CANCELLATION_REASON_MAX_LENGTH} characters`),
];

const updateBookingPaymentRules = [
  ...bookingIdParamRules,
  body('payment_status')
    .optional()
    .isIn(VALID_PAYMENT_STATUSES)
    .withMessage('Invalid payment_status'),
  body('paid_amount')
    .optional()
    .isFloat({ min: 0 })
    .withMessage('paid_amount must be a non-negative number')
    .toFloat(),
  body('refunded_amount')
    .optional()
    .isFloat({ min: 0 })
    .withMessage('refunded_amount must be a non-negative number')
    .toFloat(),
  body('payment_method')
    .optional({ values: 'null' })
    .isString()
    .trim()
    .isLength({ max: PAYMENT_METHOD_MAX_LENGTH })
    .withMessage(`payment_method cannot exceed ${PAYMENT_METHOD_MAX_LENGTH} characters`),
  body('payment_notes')
    .optional({ values: 'null' })
    .isString()
    .trim()
    .isLength({ max: PAYMENT_NOTES_MAX_LENGTH })
    .withMessage(`payment_notes cannot exceed ${PAYMENT_NOTES_MAX_LENGTH} characters`),
];

module.exports = {
  bookingIdParamRules,
  createUserBookingRules,
  createAdminBookingRules,
  listBookingsQueryRules,
  exportBookingsQueryRules,
  cancelUserBookingRules,
  updateBookingStatusRules,
  updateBookingPaymentRules,
};
