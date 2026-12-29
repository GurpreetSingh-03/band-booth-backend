const { pool } = require('../config/db');
const {
  INSTRUMENT_STATUSES,
  DEFAULT_INSTRUMENT_CATEGORY,
  DEFAULT_INSTRUMENT_PRICE,
  ACTIVE_BOOKING_STATUSES,
  PAGINATION,
} = require('../config/constants');
const { buildPaginationMeta } = require('../utils/pagination');
const { getStudioNowParts } = require('../utils/booking');

const INSTRUMENT_COLUMNS = `
  id, name, category, description, image_url, total_quantity, maintenance_quantity,
  GREATEST(total_quantity - maintenance_quantity, 0) AS usable_quantity,
  price, status, created_at, updated_at
`;

const findAll = async ({
  includeInactive = false,
  category = null,
  page = PAGINATION.DEFAULT_PAGE,
  limit = PAGINATION.DEFAULT_LIMIT,
  offset = 0,
} = {}) => {
  const conditions = [];
  const params = [];

  if (!includeInactive) {
    conditions.push('status = ?');
    params.push(INSTRUMENT_STATUSES.ACTIVE);
  }
  if (category) {
    conditions.push('category = ?');
    params.push(category);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM instruments ${where}`, params);
  const [rows] = await pool.query(
    `SELECT ${INSTRUMENT_COLUMNS} FROM instruments ${where} ORDER BY category ASC, name ASC LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return {
    items: rows,
    pagination: buildPaginationMeta({ page, limit, total }),
  };
};

const findById = async (id) => {
  const [rows] = await pool.query(
    `SELECT ${INSTRUMENT_COLUMNS} FROM instruments WHERE id = ? LIMIT 1`,
    [id]
  );
  return rows[0] || null;
};

const findByName = async (name, excludeId = null) => {
  const params = [name];
  let sql = 'SELECT id, name FROM instruments WHERE name = ?';
  if (excludeId !== null) {
    sql += ' AND id != ?';
    params.push(excludeId);
  }
  sql += ' LIMIT 1';
  const [rows] = await pool.query(sql, params);
  return rows[0] || null;
};

const findAvailabilityForSlot = async ({
  bookingDate,
  startTime,
  endTime,
  includeInactive = false,
  category = null,
  page = PAGINATION.DEFAULT_PAGE,
  limit = PAGINATION.DEFAULT_LIMIT,
  offset = 0,
}) => {
  const conditions = [];
  const filterParams = [];

  if (!includeInactive) {
    conditions.push('i.status = ?');
    filterParams.push(INSTRUMENT_STATUSES.ACTIVE);
  }
  if (category) {
    conditions.push('i.category = ?');
    filterParams.push(category);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const [[{ total }]] = await pool.query(
    `SELECT COUNT(*) AS total FROM instruments i ${where}`,
    filterParams
  );

  const [rows] = await pool.query(
    `SELECT
       i.id,
       i.name,
       i.category,
       i.description,
       i.image_url,
       i.total_quantity,
       i.maintenance_quantity,
       GREATEST(i.total_quantity - i.maintenance_quantity, 0) AS usable_quantity,
       CAST(COALESCE(booked.booked_qty, 0) AS UNSIGNED) AS booked_quantity,
       CAST(
         GREATEST(
           GREATEST(i.total_quantity - i.maintenance_quantity, 0) - COALESCE(booked.booked_qty, 0),
           0
         ) AS UNSIGNED
       ) AS available_quantity,
       i.price,
       i.status
     FROM instruments i
     LEFT JOIN (
       SELECT bi.instrument_id, SUM(bi.quantity) AS booked_qty
       FROM booking_instruments bi
       INNER JOIN bookings b ON b.id = bi.booking_id
       WHERE b.booking_date = ?
         AND b.status IN (?)
         AND b.start_time < ?
         AND b.end_time > ?
       GROUP BY bi.instrument_id
     ) booked ON booked.instrument_id = i.id
     ${where}
     ORDER BY i.category ASC, i.name ASC
     LIMIT ? OFFSET ?`,
    [bookingDate, ACTIVE_BOOKING_STATUSES, endTime, startTime, ...filterParams, limit, offset]
  );

  return {
    items: rows,
    pagination: buildPaginationMeta({ page, limit, total }),
  };
};

const createInstrument = async ({
  name,
  category = DEFAULT_INSTRUMENT_CATEGORY,
  description = null,
  image_url = null,
  total_quantity = 0,
  maintenance_quantity = 0,
  price = DEFAULT_INSTRUMENT_PRICE,
  status = INSTRUMENT_STATUSES.ACTIVE,
}) => {
  const [result] = await pool.query(
    `INSERT INTO instruments
      (name, category, description, image_url, total_quantity, maintenance_quantity, price, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [name, category, description, image_url, total_quantity, maintenance_quantity, price, status]
  );
  return findById(result.insertId);
};

const updateInstrument = async (id, fields) => {
  const allowed = [
    'name',
    'category',
    'description',
    'image_url',
    'total_quantity',
    'maintenance_quantity',
    'price',
    'status',
  ];

  const updates = [];
  const params = [];

  for (const key of allowed) {
    if (fields[key] !== undefined) {
      updates.push(`${key} = ?`);
      params.push(fields[key]);
    }
  }

  if (updates.length === 0) {
    return findById(id);
  }

  params.push(id);
  await pool.query(`UPDATE instruments SET ${updates.join(', ')} WHERE id = ?`, params);
  return findById(id);
};

const hasBookings = async (instrumentId) => {
  const [rows] = await pool.query(
    'SELECT id FROM booking_instruments WHERE instrument_id = ? LIMIT 1',
    [instrumentId]
  );
  return rows.length > 0;
};

const getMaxFutureBookedSlot = async (instrumentId) => {
  const now = getStudioNowParts();
  const [rows] = await pool.query(
    `SELECT
       DATE_FORMAT(b.booking_date, '%Y-%m-%d') AS booking_date,
       b.start_time,
       b.end_time,
       bi.quantity
     FROM booking_instruments bi
     INNER JOIN bookings b ON b.id = bi.booking_id
     WHERE bi.instrument_id = ?
       AND b.status IN (?)
       AND (b.booking_date > ? OR (b.booking_date = ? AND b.end_time > ?))`,
    [instrumentId, ACTIVE_BOOKING_STATUSES, now.date, now.date, now.time]
  );

  if (rows.length === 0) {
    return { maxBookedQty: 0, peakDate: null };
  }

  const byDate = new Map();
  for (const row of rows) {
    if (!byDate.has(row.booking_date)) byDate.set(row.booking_date, []);
    const startH = Number(String(row.start_time).slice(0, 2));
    const endH = Number(String(row.end_time).slice(0, 2));
    const qty = Number(row.quantity || 0);
    byDate.get(row.booking_date).push({ hour: startH, delta: qty });
    byDate.get(row.booking_date).push({ hour: endH, delta: -qty });
  }

  let maxBookedQty = 0;
  let peakDate = null;

  for (const [dateStr, events] of byDate.entries()) {
    // End events (-delta) come before start events (+delta) at the same hour (zero-gap allowed)
    events.sort((a, b) => (a.hour !== b.hour ? a.hour - b.hour : a.delta - b.delta));
    let running = 0;
    for (const ev of events) {
      running += ev.delta;
      if (running > maxBookedQty) {
        maxBookedQty = running;
        peakDate = dateStr;
      }
    }
  }

  return { maxBookedQty, peakDate };
};

const deleteInstrument = async (id) => {
  const [result] = await pool.query('DELETE FROM instruments WHERE id = ?', [id]);
  return result.affectedRows > 0;
};

module.exports = {
  findAll,
  findById,
  findByName,
  findAvailabilityForSlot,
  createInstrument,
  updateInstrument,
  hasBookings,
  getMaxFutureBookedSlot,
  deleteInstrument,
};
