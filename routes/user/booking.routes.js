const express = require('express');
const router = express.Router();
const validateRequest = require('../../middlewares/validate.middleware');
const {
  bookingIdParamRules,
  createUserBookingRules,
  listBookingsQueryRules,
  cancelUserBookingRules,
} = require('../../validators/booking.validator');
const {
  createBooking,
  listMyBookings,
  getMyBooking,
  cancelMyBooking,
} = require('../../controllers/user/booking.controller');

router.post('/', createUserBookingRules, validateRequest, createBooking);
router.get('/', listBookingsQueryRules, validateRequest, listMyBookings);
router.get('/:id', bookingIdParamRules, validateRequest, getMyBooking);
router.patch('/:id/cancel', cancelUserBookingRules, validateRequest, cancelMyBooking);

module.exports = router;
