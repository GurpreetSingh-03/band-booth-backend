const Booking = require('../../models/booking.model');
const User = require('../../models/user.model');
const {
  BOOKING_STATUSES,
  BOOKING_CANCELLATION_ACTORS,
  HTTP_STATUS,
} = require('../../config/constants');
const { parseBookingSlot } = require('../../utils/booking');
const { parsePagination } = require('../../utils/pagination');
const { sendSuccess, sendPaginated, sendError } = require('../../utils/response');

const listBookings = async (req, res) => {
  try {
    const { room_id, user_id, date, from_date, to_date, status, upcoming } = req.query;
    const { page, limit } = parsePagination(req.query);

    const result = await Booking.findBookings({
      roomId: room_id || null,
      userId: user_id || null,
      date: date || null,
      fromDate: from_date || null,
      toDate: to_date || null,
      status: status || null,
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
    console.error('admin listBookings error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to fetch bookings',
    });
  }
};

const getBooking = async (req, res) => {
  try {
    const booking = await Booking.findByIdWithDetails(req.params.id);
    if (!booking) {
      return sendError(res, { statusCode: HTTP_STATUS.NOT_FOUND, message: 'Booking not found' });
    }
    return sendSuccess(res, { message: 'Booking fetched successfully', data: booking });
  } catch (error) {
    console.error('admin getBooking error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to fetch booking',
    });
  }
};

const createBooking = async (req, res) => {
  try {
    const roomId = req.body.room_id;
    const targetUserId = req.body.user_id || req.user.id;

    const targetUser = await User.findById(targetUserId);
    if (!targetUser) {
      return sendError(res, { statusCode: HTTP_STATUS.NOT_FOUND, message: 'Target user not found' });
    }

    const slot = parseBookingSlot({
      booking_date: req.body.booking_date,
      start_time: req.body.start_time,
      end_time: req.body.end_time,
      allowPast: true,
    });

    const booking = await Booking.createBookingAtomic({
      userId: targetUserId,
      roomId,
      bookingDate: slot.bookingDate,
      startTime: slot.startTime,
      endTime: slot.endTime,
      startHour: slot.startHour,
      endHour: slot.endHour,
      durationHours: slot.durationHours,
      instruments: req.body.instruments || [],
      notes: req.body.notes || null,
      status: req.body.status || BOOKING_STATUSES.CONFIRMED,
    });

    return sendSuccess(res, {
      statusCode: HTTP_STATUS.CREATED,
      message: 'Booking created successfully',
      data: booking,
    });
  } catch (error) {
    if (error instanceof Booking.BookingConflictError) {
      return sendError(res, { statusCode: error.statusCode, message: error.message });
    }
    console.error('admin createBooking error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to create booking',
    });
  }
};

const updateBookingStatus = async (req, res) => {
  try {
    const id = req.params.id;
    const { status, cancellation_reason = null } = req.body;

    const existing = await Booking.findByIdWithDetails(id);
    if (!existing) {
      return sendError(res, { statusCode: HTTP_STATUS.NOT_FOUND, message: 'Booking not found' });
    }

    const isCancel = status === BOOKING_STATUSES.CANCELLED;
    const updated = await Booking.updateStatus({
      bookingId: id,
      status,
      cancelledBy: isCancel ? BOOKING_CANCELLATION_ACTORS.ADMIN : null,
      cancellationReason: isCancel ? cancellation_reason : null,
    });

    return sendSuccess(res, {
      message: `Booking marked as ${status}`,
      data: updated,
    });
  } catch (error) {
    console.error('admin updateBookingStatus error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to update booking status',
    });
  }
};

module.exports = {
  listBookings,
  getBooking,
  createBooking,
  updateBookingStatus,
};
