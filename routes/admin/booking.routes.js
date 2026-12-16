const express = require('express');
const router = express.Router();
const validateRequest = require('../../middlewares/validate.middleware');
const {
  bookingIdParamRules,
  createAdminBookingRules,
  listBookingsQueryRules,
  updateBookingStatusRules,
} = require('../../validators/booking.validator');
const {
  listBookings,
  getBooking,
  createBooking,
  updateBookingStatus,
} = require('../../controllers/admin/booking.controller');

router.get('/', listBookingsQueryRules, validateRequest, listBookings);
router.get('/:id', bookingIdParamRules, validateRequest, getBooking);
router.post('/', createAdminBookingRules, validateRequest, createBooking);
router.patch('/:id/status', updateBookingStatusRules, validateRequest, updateBookingStatus);

module.exports = router;
