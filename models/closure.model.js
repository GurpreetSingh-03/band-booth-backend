const { pool } = require('../config/db');
const {
  ACTIVE_BOOKING_STATUSES,
  CLOSURE_SCOPES,
  HTTP_STATUS,
  PAGINATION,
} = require('../config/constants');
const { getStudioNowParts } = require('../utils/booking');
const { buildPaginationMeta } = require('../utils/pagination');
const { BookingConflictError } = require('./booking.model');

const CLOSURE_SELECT = `
  c.id,
  c.room_id,
  COALESCE(r.name, 'All Rooms (Studio-Wide)') AS room_name,
  CASE WHEN c.room_id IS NULL THEN 'studio_wide' ELSE 'room' END AS scope,
  DATE_FORMAT(c.start_date, '%Y-%m-%d') AS start_date,
  DATE_FORMAT(c.end_date, '%Y-%m-%d') AS end_date,
  c.start_time,
  c.end_time,
  CASE WHEN c.start_time IS NULL AND c.end_time IS NULL THEN TRUE ELSE FALSE END AS is_full_day,
  c.reason,
  c.created_by,
  u.email AS created_by_email,
  c.created_at,
  c.updated_at
`;

const formatClosureRow = (row) => ({
  ...row,
  is_full_day: Boolean(row.is_full_day),
});

const findClosureById = async (id) => {
  const [rows] = await pool.query(
    `SELECT ${CLOSURE_SELECT}
     FROM room_closures c
     LEFT JOIN rooms r ON r.id = c.room_id
     LEFT JOIN users u ON u.id = c.created_by
     WHERE c.id = ?
     LIMIT 1`,
    [id]
  );
  return rows[0] ? formatClosureRow(rows[0]) : null;
};

const findClosures = async ({
  roomId = null,
  scope = null,
  fromDate = null,
  toDate = null,
  upcoming = false,
  page = PAGINATION.DEFAULT_PAGE,
  limit = PAGINATION.DEFAULT_LIMIT,
  offset = 0,
} = {}) => {
  const conditions = [];
  const params = [];

  if (roomId !== null && roomId !== undefined) {
    conditions.push('c.room_id = ?');
    params.push(roomId);
  }
  if (scope === CLOSURE_SCOPES.STUDIO) {
    conditions.push('c.room_id IS NULL');
  } else if (scope === CLOSURE_SCOPES.ROOM) {
    conditions.push('c.room_id IS NOT NULL');
  }
  if (fromDate) {
    conditions.push('c.end_date >= ?');
    params.push(fromDate);
  }
  if (toDate) {
    conditions.push('c.start_date <= ?');
    params.push(toDate);
  }
  if (upcoming) {
    const now = getStudioNowParts();
    conditions.push(
      '(c.end_date > ? OR (c.end_date = ? AND (c.end_time IS NULL OR c.end_time > ?)))'
    );
    params.push(now.date, now.date, now.time);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const [[countRows], [rows]] = await Promise.all([
    pool.query(`SELECT COUNT(*) AS total FROM room_closures c ${whereSql}`, params),
    pool.query(
      `SELECT ${CLOSURE_SELECT}
       FROM room_closures c
       LEFT JOIN rooms r ON r.id = c.room_id
       LEFT JOIN users u ON u.id = c.created_by
       ${whereSql}
       ORDER BY c.start_date ASC, COALESCE(c.start_time, '00:00:00') ASC, c.id ASC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    ),
  ]);

  const total = Number(countRows[0]?.total || 0);
  return {
    items: rows.map(formatClosureRow),
    pagination: buildPaginationMeta({ page, limit, total }),
  };
};

const getClosuresForRoomDate = async (roomId, dateStr) => {
  const [rows] = await pool.query(
    `SELECT
       c.id,
       c.room_id,
       CASE WHEN c.room_id IS NULL THEN 'studio_wide' ELSE 'room' END AS scope,
       DATE_FORMAT(c.start_date, '%Y-%m-%d') AS start_date,
       DATE_FORMAT(c.end_date, '%Y-%m-%d') AS end_date,
       c.start_time,
       c.end_time,
       CASE WHEN c.start_time IS NULL AND c.end_time IS NULL THEN TRUE ELSE FALSE END AS is_full_day,
       c.reason
     FROM room_closures c
     WHERE (c.room_id = ? OR c.room_id IS NULL)
       AND c.start_date <= ?
       AND c.end_date >= ?
     ORDER BY COALESCE(c.start_time, '00:00:00') ASC, c.id ASC`,
    [roomId, dateStr, dateStr]
  );

  return rows.map((row) => ({
    ...row,
    is_full_day: Boolean(row.is_full_day),
  }));
};

const createClosureAtomic = async ({
  roomId = null,
  startDate,
  endDate,
  startTime = null,
  endTime = null,
  reason,
  createdBy = null,
}) => {
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    if (roomId !== null && roomId !== undefined) {
      const [roomRows] = await connection.query(
        'SELECT id, name FROM rooms WHERE id = ? LIMIT 1',
        [roomId]
      );
      if (!roomRows[0]) {
        throw new BookingConflictError('Room not found', HTTP_STATUS.NOT_FOUND);
      }
    }

    const bookingConditions = [
      'b.booking_date >= ?',
      'b.booking_date <= ?',
      'b.status IN (?)',
    ];
    const bookingParams = [startDate, endDate, ACTIVE_BOOKING_STATUSES];

    if (roomId !== null && roomId !== undefined) {
      bookingConditions.push('b.room_id = ?');
      bookingParams.push(roomId);
    }
    if (startTime !== null && endTime !== null) {
      bookingConditions.push('b.start_time < ? AND b.end_time > ?');
      bookingParams.push(endTime, startTime);
    }

    const [conflicts] = await connection.query(
      `SELECT COUNT(*) AS conflict_count
       FROM bookings b
       WHERE ${bookingConditions.join(' AND ')}`,
      bookingParams
    );

    const conflictCount = Number(conflicts[0]?.conflict_count || 0);
    if (conflictCount > 0) {
      throw new BookingConflictError(
        `Cannot create closure: ${conflictCount} active booking(s) already exist during this period. Cancel or move them first.`,
        HTTP_STATUS.CONFLICT
      );
    }

    const [result] = await connection.query(
      `INSERT INTO room_closures
        (room_id, start_date, end_date, start_time, end_time, reason, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [roomId, startDate, endDate, startTime, endTime, reason, createdBy]
    );

    await connection.commit();
    return findClosureById(result.insertId);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
};

const deleteClosure = async (id) => {
  const [result] = await pool.query('DELETE FROM room_closures WHERE id = ?', [id]);
  return result.affectedRows > 0;
};

module.exports = {
  findClosureById,
  findClosures,
  getClosuresForRoomDate,
  createClosureAtomic,
  deleteClosure,
};
