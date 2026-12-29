const express = require('express');
const router = express.Router();
const validateRequest = require('../../middlewares/validate.middleware');
const {
  bookingIdParamRules,
  createAdminBookingRules,
  listBookingsQueryRules,
  exportBookingsQueryRules,
  updateBookingStatusRules,
  updateBookingPaymentRules,
} = require('../../validators/booking.validator');
const {
  listBookings,
  exportBookings,
  getBooking,
  getBookingHistory,
  createBooking,
  updateBookingStatus,
  updateBookingPayment,
} = require('../../controllers/admin/booking.controller');

router.get('/', listBookingsQueryRules, validateRequest, listBookings);
router.get('/export', exportBookingsQueryRules, validateRequest, exportBookings);
router.get('/:id', bookingIdParamRules, validateRequest, getBooking);
router.get('/:id/history', bookingIdParamRules, validateRequest, getBookingHistory);
router.post('/', createAdminBookingRules, validateRequest, createBooking);
router.patch('/:id/status', updateBookingStatusRules, validateRequest, updateBookingStatus);
router.patch('/:id/payment', updateBookingPaymentRules, validateRequest, updateBookingPayment);

module.exports = router;
