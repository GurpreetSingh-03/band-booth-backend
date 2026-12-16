const { pool } = require('../config/db');
const {
  BOOKING_STATUSES,
  ACTIVE_BOOKING_STATUSES,
  ROOM_STATUSES,
  INSTRUMENT_STATUSES,
  HTTP_STATUS,
  PAGINATION,
} = require('../config/constants');
const { calculateRoomPrice, generateBookingCode, getStudioTodayDate } = require('../utils/booking');
const { buildPaginationMeta } = require('../utils/pagination');
const Setting = require('./setting.model');

class BookingConflictError extends Error {
  constructor(message, statusCode = HTTP_STATUS.CONFLICT) {
    super(message);
    this.name = 'BookingConflictError';
    this.statusCode = statusCode;
  }
}

const normalizeRequestedInstruments = (items) => {
  if (!Array.isArray(items) || items.length === 0) return [];

  const merged = new Map();
  for (const item of items) {
    const instrumentId = Number(item?.instrument_id);
    const quantity = item?.quantity === undefined ? 1 : Number(item.quantity);

    if (!Number.isInteger(instrumentId) || instrumentId <= 0) {
      throw new BookingConflictError('Each instrument must have a valid instrument_id', HTTP_STATUS.BAD_REQUEST);
    }
    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw new BookingConflictError('Each instrument quantity must be a positive integer', HTTP_STATUS.BAD_REQUEST);
    }

    merged.set(instrumentId, (merged.get(instrumentId) || 0) + quantity);
  }

  return Array.from(merged.entries()).map(([instrument_id, quantity]) => ({
    instrument_id,
    quantity,
  }));
};

const attachInstrumentsToBookings = async (bookings) => {
  if (!bookings.length) return bookings;

  const ids = bookings.map((b) => b.id);
  const [rows] = await pool.query(
    `SELECT bi.booking_id, bi.instrument_id, i.name, i.category, bi.quantity, bi.unit_price
     FROM booking_instruments bi
     JOIN instruments i ON i.id = bi.instrument_id
     WHERE bi.booking_id IN (?)
     ORDER BY i.name ASC`,
    [ids]
  );

  const grouped = new Map();
  for (const row of rows) {
    if (!grouped.has(row.booking_id)) {
      grouped.set(row.booking_id, []);
    }
    grouped.get(row.booking_id).push({
      instrument_id: row.instrument_id,
      name: row.name,
      category: row.category,
      quantity: row.quantity,
      unit_price: Number(row.unit_price),
    });
  }

  return bookings.map((b) => ({
    ...b,
    room_price: Number(b.room_price),
    instruments_price: Number(b.instruments_price),
    total_price: Number(b.total_price),
    instruments: grouped.get(b.id) || [],
  }));
};

const findByIdWithDetails = async (id) => {
  const [rows] = await pool.query(
    `SELECT
       b.id, b.booking_code, b.user_id, u.email AS user_email,
       b.room_id, r.name AS room_name, r.dimensions AS room_dimensions,
       DATE_FORMAT(b.booking_date, '%Y-%m-%d') AS booking_date,
       b.start_time, b.end_time, b.duration_hours,
       b.room_price, b.instruments_price, b.total_price,
       b.status, b.notes, b.cancelled_by, b.cancellation_reason,
       b.created_at, b.updated_at
     FROM bookings b
     JOIN users u ON u.id = b.user_id
     JOIN rooms r ON r.id = b.room_id
     WHERE b.id = ?
     LIMIT 1`,
    [id]
  );

  if (!rows[0]) return null;
  const [detailed] = await attachInstrumentsToBookings(rows);
  return detailed;
};

const findBookings = async ({
  userId = null,
  roomId = null,
  date = null,
  fromDate = null,
  toDate = null,
  status = null,
  upcoming = false,
  page = PAGINATION.DEFAULT_PAGE,
  limit = PAGINATION.DEFAULT_LIMIT,
} = {}) => {
  const conditions = [];
  const params = [];

  if (userId !== null) {
    conditions.push('b.user_id = ?');
    params.push(userId);
  }
  if (roomId !== null) {
    conditions.push('b.room_id = ?');
    params.push(roomId);
  }
  if (date) {
    conditions.push('b.booking_date = ?');
    params.push(date);
  }
  if (fromDate) {
    conditions.push('b.booking_date >= ?');
    params.push(fromDate);
  }
  if (toDate) {
    conditions.push('b.booking_date <= ?');
    params.push(toDate);
  }
  if (status) {
    conditions.push('b.status = ?');
    params.push(status);
  }
  if (upcoming) {
    conditions.push('b.booking_date >= ? AND b.status IN (?)');
    params.push(getStudioTodayDate(), ACTIVE_BOOKING_STATUSES);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const offset = (page - 1) * limit;

  const [[{ total }]] = await pool.query(
    `SELECT COUNT(*) AS total FROM bookings b ${where}`,
    params
  );

  const [rows] = await pool.query(
    `SELECT
       b.id, b.booking_code, b.user_id, u.email AS user_email,
       b.room_id, r.name AS room_name, r.dimensions AS room_dimensions,
       DATE_FORMAT(b.booking_date, '%Y-%m-%d') AS booking_date,
       b.start_time, b.end_time, b.duration_hours,
       b.room_price, b.instruments_price, b.total_price,
       b.status, b.notes, b.cancelled_by, b.cancellation_reason,
       b.created_at, b.updated_at
     FROM bookings b
     JOIN users u ON u.id = b.user_id
     JOIN rooms r ON r.id = b.room_id
     ${where}
     ORDER BY b.booking_date DESC, b.start_time ASC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  const items = await attachInstrumentsToBookings(rows);
  return {
    items,
    pagination: buildPaginationMeta({ page, limit, total }),
  };
};

const createBookingAtomic = async ({
  userId,
  roomId,
  bookingDate,
  startTime,
  endTime,
  startHour,
  endHour,
  durationHours,
  instruments = [],
  notes = null,
  status = BOOKING_STATUSES.CONFIRMED,
  enforceUserSettings = false,
}) => {
  if (enforceUserSettings) {
    const settings = await Setting.getSettingsMap();
    if (!settings.is_user_panel_visible) {
      throw new BookingConflictError(
        'User bookings are currently disabled by admin',
        HTTP_STATUS.FORBIDDEN
      );
    }
    if (settings.is_fixed_hours && durationHours !== Number(settings.fixed_booking_hours)) {
      throw new BookingConflictError(
        `Bookings must be exactly ${settings.fixed_booking_hours} hour(s)`,
        HTTP_STATUS.BAD_REQUEST
      );
    }
  }

  const requestedInstruments = normalizeRequestedInstruments(instruments);
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    // 1. Lock room row and verify it is active
    const [roomRows] = await connection.query(
      `SELECT id, name, day_price, night_weekend_price, hourly_rate, pricing_mode, status
       FROM rooms WHERE id = ? LIMIT 1 FOR UPDATE`,
      [roomId]
    );
    const room = roomRows[0];
    if (!room) {
      throw new BookingConflictError('Room not found', HTTP_STATUS.NOT_FOUND);
    }
    if (room.status !== ROOM_STATUSES.ACTIVE) {
      throw new BookingConflictError(
        `Room "${room.name}" is currently unavailable (${room.status})`,
        HTTP_STATUS.BAD_REQUEST
      );
    }

    // 2. Check room overlap (back-to-back allowed: strict < and >)
    const [roomOverlap] = await connection.query(
      `SELECT id, start_time, end_time
       FROM bookings
       WHERE room_id = ?
         AND booking_date = ?
         AND status IN (?)
         AND start_time < ?
         AND end_time > ?
       LIMIT 1 FOR UPDATE`,
      [roomId, bookingDate, ACTIVE_BOOKING_STATUSES, endTime, startTime]
    );
    if (roomOverlap.length > 0) {
      throw new BookingConflictError(
        `Room "${room.name}" is already booked for this time slot`,
        HTTP_STATUS.CONFLICT
      );
    }

    // 3. Validate & lock requested instruments and compute slot availability
    let instrumentsPrice = 0;
    const allocatedInstruments = [];

    if (requestedInstruments.length > 0) {
      const requestedIds = requestedInstruments.map((i) => i.instrument_id);

      const [instrumentRows] = await connection.query(
        `SELECT id, name, total_quantity, maintenance_quantity, price, status
         FROM instruments
         WHERE id IN (?)
         FOR UPDATE`,
        [requestedIds]
      );

      const instrumentMap = new Map(instrumentRows.map((row) => [row.id, row]));

      const [bookedRows] = await connection.query(
        `SELECT bi.instrument_id, COALESCE(SUM(bi.quantity), 0) AS booked_qty
         FROM booking_instruments bi
         JOIN bookings b ON b.id = bi.booking_id
         WHERE b.booking_date = ?
           AND b.status IN (?)
           AND b.start_time < ?
           AND b.end_time > ?
           AND bi.instrument_id IN (?)
         GROUP BY bi.instrument_id`,
        [bookingDate, ACTIVE_BOOKING_STATUSES, endTime, startTime, requestedIds]
      );

      const bookedMap = new Map(
        bookedRows.map((row) => [row.instrument_id, Number(row.booked_qty)])
      );

      for (const reqItem of requestedInstruments) {
        const inst = instrumentMap.get(reqItem.instrument_id);
        if (!inst) {
          throw new BookingConflictError(
            `Instrument ID ${reqItem.instrument_id} not found`,
            HTTP_STATUS.NOT_FOUND
          );
        }
        if (inst.status !== INSTRUMENT_STATUSES.ACTIVE) {
          throw new BookingConflictError(
            `Instrument "${inst.name}" is currently inactive`,
            HTTP_STATUS.BAD_REQUEST
          );
        }

        const usableQty = Math.max(inst.total_quantity - inst.maintenance_quantity, 0);
        const bookedQty = bookedMap.get(inst.id) || 0;
        const availableQty = Math.max(usableQty - bookedQty, 0);

        if (reqItem.quantity > availableQty) {
          throw new BookingConflictError(
            `Insufficient "${inst.name}" available for this time slot (requested: ${reqItem.quantity}, available: ${availableQty})`,
            HTTP_STATUS.CONFLICT
          );
        }

        const unitPrice = Number(inst.price || 0);
        instrumentsPrice += unitPrice * reqItem.quantity;

        allocatedInstruments.push({
          instrument_id: inst.id,
          quantity: reqItem.quantity,
          unit_price: unitPrice,
        });
      }
    }

    // 4. Calculate simple room + instruments total
    const roomPrice = calculateRoomPrice({
      room,
      bookingDate,
      startHour,
      endHour,
      durationHours,
    });
    const totalPrice = Number((roomPrice + instrumentsPrice).toFixed(2));
    const bookingCode = generateBookingCode(bookingDate);

    // 5. Insert booking & instrument allocations
    const [bookingResult] = await connection.query(
      `INSERT INTO bookings
        (booking_code, user_id, room_id, booking_date, start_time, end_time, duration_hours, room_price, instruments_price, total_price, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        bookingCode,
        userId,
        roomId,
        bookingDate,
        startTime,
        endTime,
        durationHours,
        roomPrice,
        Number(instrumentsPrice.toFixed(2)),
        totalPrice,
        status,
        notes,
      ]
    );

    const bookingId = bookingResult.insertId;

    if (allocatedInstruments.length > 0) {
      const values = allocatedInstruments.map((item) => [
        bookingId,
        item.instrument_id,
        item.quantity,
        item.unit_price,
      ]);
      await connection.query(
        'INSERT INTO booking_instruments (booking_id, instrument_id, quantity, unit_price) VALUES ?',
        [values]
      );
    }

    await connection.commit();
    return findByIdWithDetails(bookingId);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
};

const updateStatus = async ({ bookingId, status, cancelledBy = null, cancellationReason = null }) => {
  await pool.query(
    `UPDATE bookings
     SET status = ?, cancelled_by = ?, cancellation_reason = ?
     WHERE id = ?`,
    [status, cancelledBy, cancellationReason, bookingId]
  );
  return findByIdWithDetails(bookingId);
};

module.exports = {
  BookingConflictError,
  findByIdWithDetails,
  findBookings,
  createBookingAtomic,
  updateStatus,
};
