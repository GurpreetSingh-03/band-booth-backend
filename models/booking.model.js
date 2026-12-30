const { pool } = require('../config/db');
const {
  BOOKING_STATUSES,
  ACTIVE_BOOKING_STATUSES,
  ALLOWED_BOOKING_TRANSITIONS,
  BOOKING_SOURCES,
  PAYMENT_STATUSES,
  ROOM_STATUSES,
  INSTRUMENT_STATUSES,
  BOOKING_CANCELLATION_ACTORS,
  STATUS_LOG_ACTORS,
  HTTP_STATUS,
  PAGINATION,
} = require('../config/constants');
const {
  calculateRoomPrice,
  generateBookingCode,
  getStudioNowParts,
} = require('../utils/booking');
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
      throw new BookingConflictError(
        'Each instrument must have a valid instrument_id',
        HTTP_STATUS.BAD_REQUEST
      );
    }
    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw new BookingConflictError(
        'Each instrument quantity must be a positive integer',
        HTTP_STATUS.BAD_REQUEST
      );
    }

    merged.set(instrumentId, (merged.get(instrumentId) || 0) + quantity);
  }

  return Array.from(merged.entries()).map(([instrument_id, quantity]) => ({
    instrument_id,
    quantity,
  }));
};

const safeRollback = async (connection) => {
  try {
    await connection.rollback();
  } catch {
    // Ignore rollback failure when the underlying socket is already closed
  }
};

const safeRelease = (connection, hadError = false) => {
  try {
    if (hadError && typeof connection.destroy === 'function') {
      connection.destroy();
      return;
    }
    connection.release();
  } catch {
    // Ignore release failure
  }
};

const autoCompletePastBookings = async () => {
  const now = getStudioNowParts();

  const [probeRows] = await pool.query(
    `SELECT id
     FROM bookings
     WHERE status = ?
       AND (booking_date < ? OR (booking_date = ? AND end_time <= ?))
     LIMIT 1`,
    [BOOKING_STATUSES.CONFIRMED, now.date, now.date, now.time]
  );

  if (probeRows.length === 0) {
    return 0;
  }

  const connection = await pool.getConnection();
  let hadFatalError = false;
  try {
    await connection.beginTransaction();

    const [dueRows] = await connection.query(
      `SELECT id
       FROM bookings
       WHERE status = ?
         AND (booking_date < ? OR (booking_date = ? AND end_time <= ?))
       FOR UPDATE`,
      [BOOKING_STATUSES.CONFIRMED, now.date, now.date, now.time]
    );

    if (dueRows.length > 0) {
      const dueIds = dueRows.map((r) => r.id);
      await connection.query(
        `UPDATE bookings
         SET status = ?, completed_at = UTC_TIMESTAMP()
         WHERE id IN (?)`,
        [BOOKING_STATUSES.COMPLETED, dueIds]
      );

      const logValues = dueIds.map((id) => [
        id,
        BOOKING_STATUSES.CONFIRMED,
        BOOKING_STATUSES.COMPLETED,
        null,
        STATUS_LOG_ACTORS.SYSTEM,
        'Auto-completed after session end',
        null,
      ]);

      await connection.query(
        `INSERT INTO booking_status_logs
          (booking_id, from_status, to_status, changed_by_user_id, changed_by_role, reason, metadata)
         VALUES ?`,
        [logValues]
      );
    }

    await connection.commit();
    return dueRows.length;
  } catch (error) {
    hadFatalError = Boolean(error?.fatal);
    await safeRollback(connection);
    throw error;
  } finally {
    safeRelease(connection, hadFatalError);
  }
};

const BOOKING_SELECT_FIELDS = `
  b.id,
  b.booking_code,
  b.user_id,
  b.booking_source,
  b.customer_name,
  b.customer_email,
  b.customer_phone,
  COALESCE(b.user_email_snapshot, u.email, b.customer_email) AS user_email,
  b.room_id,
  COALESCE(b.room_name_snapshot, r.name) AS room_name,
  COALESCE(b.room_dimensions_snapshot, r.dimensions) AS room_dimensions,
  DATE_FORMAT(b.booking_date, '%Y-%m-%d') AS booking_date,
  b.start_time,
  b.end_time,
  b.duration_hours,
  b.room_price,
  b.instruments_price,
  b.total_price,
  b.payment_status,
  b.paid_amount,
  b.refunded_amount,
  b.payment_method,
  b.payment_notes,
  b.paid_at,
  b.status,
  b.notes,
  b.cancelled_by,
  b.cancellation_reason,
  b.cancelled_at,
  b.completed_at,
  b.created_at,
  b.updated_at
`;

const formatBookingRow = (b, instruments = []) => ({
  ...b,
  room_price: Number(b.room_price),
  instruments_price: Number(b.instruments_price),
  total_price: Number(b.total_price),
  paid_amount: Number(b.paid_amount || 0),
  refunded_amount: Number(b.refunded_amount || 0),
  net_collected: Number((Number(b.paid_amount || 0) - Number(b.refunded_amount || 0)).toFixed(2)),
  instruments,
});

const attachInstrumentsToBookings = async (bookings) => {
  if (!bookings.length) return bookings;

  const ids = bookings.map((b) => b.id);
  const [rows] = await pool.query(
    `SELECT
       bi.booking_id,
       bi.instrument_id,
       COALESCE(bi.instrument_name_snapshot, i.name) AS name,
       COALESCE(bi.instrument_category_snapshot, i.category) AS category,
       bi.quantity,
       bi.unit_price
     FROM booking_instruments bi
     LEFT JOIN instruments i ON i.id = bi.instrument_id
     WHERE bi.booking_id IN (?)
     ORDER BY name ASC`,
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

  return bookings.map((b) => formatBookingRow(b, grouped.get(b.id) || []));
};

const getStatusHistory = async (bookingId) => {
  const [rows] = await pool.query(
    `SELECT
       l.id,
       l.booking_id,
       l.from_status,
       l.to_status,
       l.changed_by_user_id,
       u.email AS changed_by_email,
       l.changed_by_role,
       l.reason,
       l.metadata,
       l.created_at
     FROM booking_status_logs l
     LEFT JOIN users u ON u.id = l.changed_by_user_id
     WHERE l.booking_id = ?
     ORDER BY l.created_at ASC, l.id ASC`,
    [bookingId]
  );
  return rows.map((row) => ({
    ...row,
    metadata:
      typeof row.metadata === 'string'
        ? (() => {
            try {
              return JSON.parse(row.metadata);
            } catch {
              return row.metadata;
            }
          })()
        : row.metadata,
  }));
};

const findByIdWithDetails = async (
  id,
  { includeHistory = false, skipAutoComplete = false } = {}
) => {
  if (!skipAutoComplete) {
    await autoCompletePastBookings();
  }
  const [rows] = await pool.query(
    `SELECT ${BOOKING_SELECT_FIELDS}
     FROM bookings b
     LEFT JOIN users u ON u.id = b.user_id
     JOIN rooms r ON r.id = b.room_id
     WHERE b.id = ?
     LIMIT 1`,
    [id]
  );

  if (!rows[0]) return null;
  const [detailed] = await attachInstrumentsToBookings(rows);
  if (includeHistory) {
    detailed.status_history = await getStatusHistory(id);
  }
  return detailed;
};

const buildBookingFilterQuery = ({
  search = null,
  userId = null,
  roomId = null,
  date = null,
  fromDate = null,
  toDate = null,
  status = null,
  paymentStatus = null,
  bookingSource = null,
  upcoming = false,
} = {}) => {
  const conditions = [];
  const params = [];

  if (search) {
    const like = `%${search}%`;
    conditions.push(
      `(b.booking_code LIKE ? OR COALESCE(b.user_email_snapshot, u.email, b.customer_email, '') LIKE ? OR COALESCE(b.customer_name, '') LIKE ? OR COALESCE(b.room_name_snapshot, r.name, '') LIKE ? OR r.name LIKE ? OR COALESCE(u.email, '') LIKE ?)`
    );
    params.push(like, like, like, like, like, like);
  }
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
  if (paymentStatus) {
    conditions.push('b.payment_status = ?');
    params.push(paymentStatus);
  }
  if (bookingSource) {
    conditions.push('b.booking_source = ?');
    params.push(bookingSource);
  }
  if (upcoming) {
    const now = getStudioNowParts();
    conditions.push('(b.booking_date > ? OR (b.booking_date = ? AND b.end_time > ?)) AND b.status IN (?)');
    params.push(now.date, now.date, now.time, ACTIVE_BOOKING_STATUSES);
  }

  return {
    where: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '',
    params,
  };
};

const findBookings = async ({
  search = null,
  userId = null,
  roomId = null,
  date = null,
  fromDate = null,
  toDate = null,
  status = null,
  paymentStatus = null,
  bookingSource = null,
  upcoming = false,
  page = PAGINATION.DEFAULT_PAGE,
  limit = PAGINATION.DEFAULT_LIMIT,
} = {}) => {
  await autoCompletePastBookings();

  const { where, params } = buildBookingFilterQuery({
    search,
    userId,
    roomId,
    date,
    fromDate,
    toDate,
    status,
    paymentStatus,
    bookingSource,
    upcoming,
  });
  const offset = (page - 1) * limit;

  const [[{ total }]] = await pool.query(
    `SELECT COUNT(*) AS total
     FROM bookings b
     LEFT JOIN users u ON u.id = b.user_id
     JOIN rooms r ON r.id = b.room_id
     ${where}`,
    params
  );

  const [rows] = await pool.query(
    `SELECT ${BOOKING_SELECT_FIELDS}
     FROM bookings b
     LEFT JOIN users u ON u.id = b.user_id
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

const findAllForExport = async (filters = {}) => {
  await autoCompletePastBookings();
  const { where, params } = buildBookingFilterQuery(filters);

  const [rows] = await pool.query(
    `SELECT ${BOOKING_SELECT_FIELDS}
     FROM bookings b
     LEFT JOIN users u ON u.id = b.user_id
     JOIN rooms r ON r.id = b.room_id
     ${where}
     ORDER BY b.booking_date DESC, b.start_time ASC`,
    params
  );

  return attachInstrumentsToBookings(rows);
};

const insertBookingWithCodeRetry = async (connection, insertParamsBuilder) => {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const params = insertParamsBuilder();
      const [result] = await connection.query(
        `INSERT INTO bookings
          (booking_code, user_id, booking_source, customer_name, customer_email, customer_phone, user_email_snapshot,
           room_id, room_name_snapshot, room_dimensions_snapshot,
           booking_date, start_time, end_time, duration_hours,
           room_price, instruments_price, total_price,
           payment_status, paid_amount, refunded_amount, payment_method, payment_notes, paid_at,
           status, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params
      );
      return result.insertId;
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY' && attempt < 2) {
        continue;
      }
      throw err;
    }
  }
  throw new Error('Failed to generate unique booking code');
};

const createBookingAtomic = async ({
  userId = null,
  actorUserId = null,
  actorRole = STATUS_LOG_ACTORS.USER,
  bookingSource = BOOKING_SOURCES.WEB,
  customerName = null,
  customerEmail = null,
  customerPhone = null,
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
  paymentStatus = PAYMENT_STATUSES.UNPAID,
  paidAmount = 0,
  paymentMethod = null,
  paymentNotes = null,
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
    const openH = Number(settings.opening_hour);
    const closeH = Number(settings.closing_hour);
    if (startHour < openH || endHour > closeH) {
      throw new BookingConflictError(
        `Bookings must fall within studio hours (${String(openH).padStart(2, '0')}:00–${String(closeH).padStart(2, '0')}:00)`,
        HTTP_STATUS.BAD_REQUEST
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
  const acquireTxConnection = async () => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        return conn;
      } catch (err) {
        if (['ECONNRESET', 'PROTOCOL_CONNECTION_LOST', 'EPIPE'].includes(err?.code) && attempt === 0) {
          if (typeof conn.destroy === 'function') conn.destroy();
          else conn.release();
          continue;
        }
        if (typeof conn.destroy === 'function') conn.destroy();
        else conn.release();
        throw err;
      }
    }
    throw new BookingConflictError('Could not acquire database connection', 503);
  };

  const connection = await acquireTxConnection();
  let hadFatalError = false;
  let createdBookingId = null;

  try {
    // 1. Lock the target room row inside the InnoDB transaction (automatically released on commit/rollback/disconnect)
    const [roomRows] = await connection.query(
      `SELECT id, name, dimensions, day_price, night_weekend_price, hourly_rate, pricing_mode, status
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

    // Lookup user email snapshot if linked to registered user
    let userEmailSnapshot = customerEmail;
    if (userId !== null) {
      const [userRows] = await connection.query('SELECT email FROM users WHERE id = ? LIMIT 1', [
        userId,
      ]);
      userEmailSnapshot = userRows[0]?.email || customerEmail;
    }

    // 2. Check room closures / blackouts for this room or studio-wide
    const [closureOverlap] = await connection.query(
      `SELECT id, reason, start_time, end_time
       FROM room_closures
       WHERE (room_id = ? OR room_id IS NULL)
         AND start_date <= ?
         AND end_date >= ?
         AND (start_time IS NULL OR (start_time < ? AND end_time > ?))
       LIMIT 1 FOR UPDATE`,
      [roomId, bookingDate, bookingDate, endTime, startTime]
    );
    if (closureOverlap.length > 0) {
      throw new BookingConflictError(
        `Room "${room.name}" is closed for this time slot (${closureOverlap[0].reason})`,
        HTTP_STATUS.CONFLICT
      );
    }

    // 3. Check room overlap (back-to-back allowed: strict < and >)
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
        `SELECT id, name, category, total_quantity, maintenance_quantity, price, status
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
          name: inst.name,
          category: inst.category,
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
    const resolvedPaidAmount = Number(Number(paidAmount || 0).toFixed(2));
    const paidAt = resolvedPaidAmount > 0 ? new Date() : null;

    // 5. Insert booking, instrument allocations, and initial status audit log
    const bookingId = await insertBookingWithCodeRetry(connection, () => [
      generateBookingCode(bookingDate),
      userId,
      bookingSource,
      customerName,
      customerEmail,
      customerPhone,
      userEmailSnapshot,
      roomId,
      room.name,
      room.dimensions,
      bookingDate,
      startTime,
      endTime,
      durationHours,
      roomPrice,
      Number(instrumentsPrice.toFixed(2)),
      totalPrice,
      paymentStatus,
      resolvedPaidAmount,
      0,
      paymentMethod,
      paymentNotes,
      paidAt,
      status,
      notes,
    ]);

    if (allocatedInstruments.length > 0) {
      const values = allocatedInstruments.map((item) => [
        bookingId,
        item.instrument_id,
        item.name,
        item.category,
        item.quantity,
        item.unit_price,
      ]);
      await connection.query(
        'INSERT INTO booking_instruments (booking_id, instrument_id, instrument_name_snapshot, instrument_category_snapshot, quantity, unit_price) VALUES ?',
        [values]
      );
    }

    await connection.query(
      `INSERT INTO booking_status_logs
        (booking_id, from_status, to_status, changed_by_user_id, changed_by_role, reason, metadata)
       VALUES (?, NULL, ?, ?, ?, ?, ?)`,
      [
        bookingId,
        status,
        actorUserId !== null ? actorUserId : userId,
        actorRole,
        'Booking created',
        JSON.stringify({ booking_source: bookingSource }),
      ]
    );

    await connection.commit();
    createdBookingId = bookingId;
  } catch (error) {
    hadFatalError = Boolean(error?.fatal);
    await safeRollback(connection);
    throw error;
  } finally {
    safeRelease(connection, hadFatalError);
  }

  return findByIdWithDetails(createdBookingId, {
    includeHistory: true,
    skipAutoComplete: true,
  });
};

const updateStatusAtomic = async ({
  bookingId,
  toStatus,
  actorUserId = null,
  actorRole = STATUS_LOG_ACTORS.ADMIN,
  cancellationReason = null,
}) => {
  await autoCompletePastBookings();
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [rows] = await connection.query(
      'SELECT id, status, cancelled_by, cancellation_reason, cancelled_at, completed_at FROM bookings WHERE id = ? LIMIT 1 FOR UPDATE',
      [bookingId]
    );
    const existing = rows[0];
    if (!existing) {
      throw new BookingConflictError('Booking not found', HTTP_STATUS.NOT_FOUND);
    }

    if (existing.status === toStatus) {
      throw new BookingConflictError(
        `Booking is already "${toStatus}"`,
        HTTP_STATUS.BAD_REQUEST
      );
    }

    const allowedNext = ALLOWED_BOOKING_TRANSITIONS[existing.status] || [];
    if (!allowedNext.includes(toStatus)) {
      const msg =
        existing.status === BOOKING_STATUSES.CANCELLED
          ? 'Cancelled bookings cannot be reactivated; create a new booking instead.'
          : existing.status === BOOKING_STATUSES.COMPLETED
            ? 'Completed bookings cannot be modified.'
            : `Cannot change booking status from "${existing.status}" to "${toStatus}"`;
      throw new BookingConflictError(msg, HTTP_STATUS.BAD_REQUEST);
    }

    const updates = ['status = ?'];
    const params = [toStatus];

    if (toStatus === BOOKING_STATUSES.CANCELLED) {
      updates.push('cancelled_by = ?', 'cancellation_reason = ?', 'cancelled_at = UTC_TIMESTAMP()');
      params.push(
        actorRole === STATUS_LOG_ACTORS.USER
          ? BOOKING_CANCELLATION_ACTORS.USER
          : BOOKING_CANCELLATION_ACTORS.ADMIN,
        cancellationReason
      );
    } else if (toStatus === BOOKING_STATUSES.COMPLETED) {
      updates.push('completed_at = UTC_TIMESTAMP()');
    }

    params.push(bookingId);
    await connection.query(`UPDATE bookings SET ${updates.join(', ')} WHERE id = ?`, params);

    await connection.query(
      `INSERT INTO booking_status_logs
        (booking_id, from_status, to_status, changed_by_user_id, changed_by_role, reason)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        bookingId,
        existing.status,
        toStatus,
        actorUserId,
        actorRole,
        toStatus === BOOKING_STATUSES.CANCELLED ? cancellationReason : null,
      ]
    );

    await connection.commit();
  } catch (error) {
    await safeRollback(connection);
    throw error;
  } finally {
    connection.release();
  }

  return findByIdWithDetails(bookingId, { includeHistory: true, skipAutoComplete: true });
};

const updatePaymentAtomic = async ({
  bookingId,
  paymentStatus,
  paidAmount,
  refundedAmount,
  paymentMethod,
  paymentNotes,
  actorUserId,
}) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [rows] = await connection.query(
      `SELECT id, status, total_price, payment_status, paid_amount, refunded_amount, payment_method, payment_notes, paid_at
       FROM bookings WHERE id = ? LIMIT 1 FOR UPDATE`,
      [bookingId]
    );
    const existing = rows[0];
    if (!existing) {
      throw new BookingConflictError('Booking not found', HTTP_STATUS.NOT_FOUND);
    }

    const nextPaid =
      paidAmount !== undefined ? Number(Number(paidAmount).toFixed(2)) : Number(existing.paid_amount);
    const nextRefunded =
      refundedAmount !== undefined
        ? Number(Number(refundedAmount).toFixed(2))
        : Number(existing.refunded_amount);

    if (nextRefunded > nextPaid) {
      throw new BookingConflictError(
        'refunded_amount cannot exceed paid_amount',
        HTTP_STATUS.BAD_REQUEST
      );
    }

    let nextStatus = paymentStatus || existing.payment_status;
    if (!paymentStatus) {
      const total = Number(existing.total_price);
      if (nextRefunded > 0 && nextRefunded >= nextPaid) {
        nextStatus = PAYMENT_STATUSES.REFUNDED;
      } else if (nextRefunded > 0) {
        nextStatus = PAYMENT_STATUSES.PARTIALLY_REFUNDED;
      } else if (nextPaid >= total && total > 0) {
        nextStatus = PAYMENT_STATUSES.PAID;
      } else if (nextPaid > 0) {
        nextStatus = PAYMENT_STATUSES.PARTIAL;
      } else {
        nextStatus = PAYMENT_STATUSES.UNPAID;
      }
    }

    const nextMethod = paymentMethod !== undefined ? paymentMethod : existing.payment_method;
    const nextNotes = paymentNotes !== undefined ? paymentNotes : existing.payment_notes;
    const nextPaidAt =
      nextPaid > 0 && !existing.paid_at ? new Date() : existing.paid_at;

    await connection.query(
      `UPDATE bookings
       SET payment_status = ?, paid_amount = ?, refunded_amount = ?, payment_method = ?, payment_notes = ?, paid_at = ?
       WHERE id = ?`,
      [nextStatus, nextPaid, nextRefunded, nextMethod, nextNotes, nextPaidAt, bookingId]
    );

    await connection.query(
      `INSERT INTO booking_status_logs
        (booking_id, from_status, to_status, changed_by_user_id, changed_by_role, reason, metadata)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        bookingId,
        existing.status,
        existing.status,
        actorUserId,
        STATUS_LOG_ACTORS.ADMIN,
        nextNotes || `Payment updated to ${nextStatus}`,
        JSON.stringify({
          event: 'payment_updated',
          from_payment_status: existing.payment_status,
          to_payment_status: nextStatus,
          paid_amount: nextPaid,
          refunded_amount: nextRefunded,
          payment_method: nextMethod,
        }),
      ]
    );

    await connection.commit();
  } catch (error) {
    await safeRollback(connection);
    throw error;
  } finally {
    connection.release();
  }

  return findByIdWithDetails(bookingId, { includeHistory: true, skipAutoComplete: true });
};

module.exports = {
  BookingConflictError,
  autoCompletePastBookings,
  getStatusHistory,
  findByIdWithDetails,
  findBookings,
  findAllForExport,
  createBookingAtomic,
  updateStatusAtomic,
  updatePaymentAtomic,
};
