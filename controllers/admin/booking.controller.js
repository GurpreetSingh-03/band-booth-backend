const Booking = require('../../models/booking.model');
const User = require('../../models/user.model');
const {
  ROLES,
  BOOKING_STATUSES,
  BOOKING_SOURCES,
  PAYMENT_STATUSES,
  STATUS_LOG_ACTORS,
  HTTP_STATUS,
} = require('../../config/constants');
const { parseBookingSlot } = require('../../utils/booking');
const { parsePagination } = require('../../utils/pagination');
const { sendSuccess, sendPaginated, sendError } = require('../../utils/response');

const escapeCsvCell = (val) => {
  if (val === null || val === undefined) return '';
  let str = String(val);
  if (/^[=+\-@]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

const toBookingsCsv = (bookings) => {
  const headers = [
    'id',
    'booking_code',
    'booking_source',
    'status',
    'room_name',
    'booking_date',
    'start_time',
    'end_time',
    'duration_hours',
    'customer_email',
    'customer_name',
    'customer_phone',
    'room_price',
    'instruments_price',
    'total_price',
    'payment_status',
    'paid_amount',
    'refunded_amount',
    'net_collected',
    'payment_method',
    'instruments',
    'cancelled_by',
    'cancellation_reason',
    'notes',
    'created_at',
  ];

  const lines = [headers.join(',')];
  for (const b of bookings) {
    const instSummary = (b.instruments || [])
      .map((i) => `${i.name} x${i.quantity}`)
      .join('; ');
    const row = [
      b.id,
      b.booking_code,
      b.booking_source,
      b.status,
      b.room_name,
      b.booking_date,
      b.start_time,
      b.end_time,
      b.duration_hours,
      b.user_email,
      b.customer_name,
      b.customer_phone,
      b.room_price,
      b.instruments_price,
      b.total_price,
      b.payment_status,
      b.paid_amount,
      b.refunded_amount,
      b.net_collected,
      b.payment_method,
      instSummary,
      b.cancelled_by,
      b.cancellation_reason,
      b.notes,
      b.created_at instanceof Date ? b.created_at.toISOString() : b.created_at,
    ];
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return lines.join('\r\n');
};

const listBookings = async (req, res) => {
  try {
    const {
      search,
      room_id,
      user_id,
      date,
      from_date,
      to_date,
      status,
      payment_status,
      booking_source,
      upcoming,
    } = req.query;
    const { page, limit } = parsePagination(req.query);

    const result = await Booking.findBookings({
      search: search || null,
      roomId: room_id || null,
      userId: user_id || null,
      date: date || null,
      fromDate: from_date || null,
      toDate: to_date || null,
      status: status || null,
      paymentStatus: payment_status || null,
      bookingSource: booking_source || null,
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

const exportBookings = async (req, res) => {
  try {
    const {
      search,
      room_id,
      user_id,
      date,
      from_date,
      to_date,
      status,
      payment_status,
      booking_source,
      upcoming,
      format = 'json',
    } = req.query;

    const items = await Booking.findAllForExport({
      search: search || null,
      roomId: room_id || null,
      userId: user_id || null,
      date: date || null,
      fromDate: from_date || null,
      toDate: to_date || null,
      status: status || null,
      paymentStatus: payment_status || null,
      bookingSource: booking_source || null,
      upcoming: upcoming === 'true',
    });

    if (format === 'csv') {
      const csv = toBookingsCsv(items);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="band-booth-bookings.csv"');
      return res.status(HTTP_STATUS.OK).send(csv);
    }

    return sendSuccess(res, {
      message: 'Bookings exported successfully',
      data: items,
      meta: { total: items.length },
    });
  } catch (error) {
    console.error('admin exportBookings error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to export bookings',
    });
  }
};

const getBooking = async (req, res) => {
  try {
    const booking = await Booking.findByIdWithDetails(req.params.id, { includeHistory: true });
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

const getBookingHistory = async (req, res) => {
  try {
    const booking = await Booking.findByIdWithDetails(req.params.id);
    if (!booking) {
      return sendError(res, { statusCode: HTTP_STATUS.NOT_FOUND, message: 'Booking not found' });
    }
    const history = await Booking.getStatusHistory(req.params.id);
    return sendSuccess(res, {
      message: 'Booking history fetched successfully',
      data: history,
    });
  } catch (error) {
    console.error('admin getBookingHistory error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to fetch booking history',
    });
  }
};

const createBooking = async (req, res) => {
  try {
    const roomId = req.body.room_id;
    const targetUserId = req.body.user_id || null;

    if (targetUserId !== null) {
      const targetUser = await User.findById(targetUserId);
      if (!targetUser) {
        return sendError(res, { statusCode: HTTP_STATUS.NOT_FOUND, message: 'Target user not found' });
      }
      if (targetUser.role !== ROLES.USER) {
        return sendError(res, {
          statusCode: HTTP_STATUS.BAD_REQUEST,
          message: 'Admin booking user_id must belong to a customer account',
        });
      }
    }

    const slot = parseBookingSlot({
      booking_date: req.body.booking_date,
      start_time: req.body.start_time,
      end_time: req.body.end_time,
      allowPast: true,
    });
    if (slot.error) {
      return sendError(res, { statusCode: HTTP_STATUS.BAD_REQUEST, message: slot.error });
    }

    const bookingSource =
      req.body.booking_source || (targetUserId ? BOOKING_SOURCES.ADMIN : BOOKING_SOURCES.WALK_IN);

    const booking = await Booking.createBookingAtomic({
      userId: targetUserId,
      actorUserId: req.user.id,
      actorRole: STATUS_LOG_ACTORS.ADMIN,
      bookingSource,
      customerName: req.body.customer_name || null,
      customerEmail: req.body.customer_email || null,
      customerPhone: req.body.customer_phone || null,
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
      paymentStatus: req.body.payment_status || PAYMENT_STATUSES.UNPAID,
      paidAmount: req.body.paid_amount || 0,
      paymentMethod: req.body.payment_method || null,
      paymentNotes: req.body.payment_notes || null,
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

    const updated = await Booking.updateStatusAtomic({
      bookingId: id,
      toStatus: status,
      actorUserId: req.user.id,
      actorRole: STATUS_LOG_ACTORS.ADMIN,
      cancellationReason: status === BOOKING_STATUSES.CANCELLED ? cancellation_reason : null,
    });

    return sendSuccess(res, {
      message: `Booking marked as ${status}`,
      data: updated,
    });
  } catch (error) {
    if (error instanceof Booking.BookingConflictError) {
      return sendError(res, { statusCode: error.statusCode, message: error.message });
    }
    console.error('admin updateBookingStatus error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to update booking status',
    });
  }
};

const updateBookingPayment = async (req, res) => {
  try {
    const id = req.params.id;
    const {
      payment_status,
      paid_amount,
      refunded_amount,
      payment_method,
      payment_notes,
    } = req.body;

    const updated = await Booking.updatePaymentAtomic({
      bookingId: id,
      paymentStatus: payment_status,
      paidAmount: paid_amount,
      refundedAmount: refunded_amount,
      paymentMethod: payment_method,
      paymentNotes: payment_notes,
      actorUserId: req.user.id,
    });

    return sendSuccess(res, {
      message: 'Booking payment updated successfully',
      data: updated,
    });
  } catch (error) {
    if (error instanceof Booking.BookingConflictError) {
      return sendError(res, { statusCode: error.statusCode, message: error.message });
    }
    console.error('admin updateBookingPayment error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to update booking payment',
    });
  }
};

module.exports = {
  listBookings,
  exportBookings,
  getBooking,
  getBookingHistory,
  createBooking,
  updateBookingStatus,
  updateBookingPayment,
};
