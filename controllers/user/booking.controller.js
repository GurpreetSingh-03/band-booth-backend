const Booking = require('../../models/booking.model');
const {
  BOOKING_STATUSES,
  ACTIVE_BOOKING_STATUSES,
  BOOKING_SOURCES,
  STATUS_LOG_ACTORS,
  HTTP_STATUS,
} = require('../../config/constants');
const { parseBookingSlot, hasSlotStartedOrPassed } = require('../../utils/booking');
const { parsePagination } = require('../../utils/pagination');
const { sendSuccess, sendPaginated, sendError } = require('../../utils/response');

const createBooking = async (req, res) => {
  try {
    const slot = parseBookingSlot({
      booking_date: req.body.booking_date,
      start_time: req.body.start_time,
      end_time: req.body.end_time,
      allowPast: false,
    });
    if (slot.error) {
      return sendError(res, { statusCode: HTTP_STATUS.BAD_REQUEST, message: slot.error });
    }

    const booking = await Booking.createBookingAtomic({
      userId: req.user.id,
      actorUserId: req.user.id,
      actorRole: STATUS_LOG_ACTORS.USER,
      bookingSource: BOOKING_SOURCES.WEB,
      roomId: req.body.room_id,
      bookingDate: slot.bookingDate,
      startTime: slot.startTime,
      endTime: slot.endTime,
      startHour: slot.startHour,
      endHour: slot.endHour,
      durationHours: slot.durationHours,
      instruments: req.body.instruments || [],
      notes: req.body.notes || null,
      status: BOOKING_STATUSES.CONFIRMED,
      enforceUserSettings: true,
    });

    return sendSuccess(res, {
      statusCode: HTTP_STATUS.CREATED,
      message: 'Room booked successfully',
      data: booking,
    });
  } catch (error) {
    if (error instanceof Booking.BookingConflictError) {
      return sendError(res, { statusCode: error.statusCode, message: error.message });
    }
    console.error('user createBooking error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to create booking',
    });
  }
};

const listMyBookings = async (req, res) => {
  try {
    const { status, payment_status, date, upcoming } = req.query;
    const { page, limit } = parsePagination(req.query);

    const result = await Booking.findBookings({
      userId: req.user.id,
      status: status || null,
      paymentStatus: payment_status || null,
      date: date || null,
      upcoming: upcoming === 'true',
      page,
      limit,
    });

    return sendPaginated(res, {
      message: 'Bookings fetched successfully',
      items: result.items,
      pagination: result.pagination,
    });
  } catch (error) {
    console.error('user listMyBookings error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to fetch bookings',
    });
  }
};

const getMyBooking = async (req, res) => {
  try {
    const booking = await Booking.findByIdWithDetails(req.params.id);
    if (!booking || booking.user_id !== req.user.id) {
      return sendError(res, { statusCode: HTTP_STATUS.NOT_FOUND, message: 'Booking not found' });
    }
    return sendSuccess(res, { message: 'Booking fetched successfully', data: booking });
  } catch (error) {
    console.error('user getMyBooking error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to fetch booking',
    });
  }
};

const cancelMyBooking = async (req, res) => {
  try {
    const id = req.params.id;
    const booking = await Booking.findByIdWithDetails(id);
    if (!booking || booking.user_id !== req.user.id) {
      return sendError(res, { statusCode: HTTP_STATUS.NOT_FOUND, message: 'Booking not found' });
    }

    if (!ACTIVE_BOOKING_STATUSES.includes(booking.status)) {
      return sendError(res, {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        message: `Cannot cancel a booking with status "${booking.status}"`,
      });
    }

    const startHour = Number(String(booking.start_time).slice(0, 2));
    if (hasSlotStartedOrPassed(booking.booking_date, startHour)) {
      return sendError(res, {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        message: 'Cannot cancel a booking that has already started or passed',
      });
    }

    const updated = await Booking.updateStatusAtomic({
      bookingId: id,
      toStatus: BOOKING_STATUSES.CANCELLED,
      actorUserId: req.user.id,
      actorRole: STATUS_LOG_ACTORS.USER,
      cancellationReason: req.body?.reason || null,
    });

    return sendSuccess(res, {
      message: 'Booking cancelled successfully',
      data: updated,
    });
  } catch (error) {
    if (error instanceof Booking.BookingConflictError) {
      return sendError(res, { statusCode: error.statusCode, message: error.message });
    }
    console.error('user cancelMyBooking error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to cancel booking',
    });
  }
};

module.exports = {
  createBooking,
  listMyBookings,
  getMyBooking,
  cancelMyBooking,
};
