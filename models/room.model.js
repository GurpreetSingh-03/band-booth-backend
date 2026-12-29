const { pool } = require('../config/db');
const {
  ROOM_STATUSES,
  ROOM_PRICING_MODES,
  DEFAULT_ROOM_DAY_PRICE,
  DEFAULT_ROOM_NIGHT_WEEKEND_PRICE,
  ACTIVE_BOOKING_STATUSES,
  PAGINATION,
} = require('../config/constants');
const { slugify, getStudioNowParts } = require('../utils/booking');
const { buildPaginationMeta } = require('../utils/pagination');

const ROOM_COLUMNS = `
  id, name, slug, dimensions, capacity, description, included_equipment, image_url,
  day_price, night_weekend_price, hourly_rate, pricing_mode, status,
  created_at, updated_at
`;

const findAll = async ({
  includeInactive = false,
  status = null,
  page = PAGINATION.DEFAULT_PAGE,
  limit = PAGINATION.DEFAULT_LIMIT,
  offset = 0,
} = {}) => {
  const conditions = [];
  const params = [];

  if (!includeInactive) {
    conditions.push('status = ?');
    params.push(ROOM_STATUSES.ACTIVE);
  } else if (status) {
    conditions.push('status = ?');
    params.push(status);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM rooms ${where}`, params);
  const [rows] = await pool.query(
    `SELECT ${ROOM_COLUMNS} FROM rooms ${where} ORDER BY id ASC LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return {
    items: rows,
    pagination: buildPaginationMeta({ page, limit, total }),
  };
};

const findById = async (id) => {
  const [rows] = await pool.query(`SELECT ${ROOM_COLUMNS} FROM rooms WHERE id = ? LIMIT 1`, [id]);
  return rows[0] || null;
};

const findByNameOrSlug = async (name, slug, excludeId = null) => {
  const params = [name, slug];
  let sql = 'SELECT id, name, slug FROM rooms WHERE (name = ? OR slug = ?)';
  if (excludeId !== null) {
    sql += ' AND id != ?';
    params.push(excludeId);
  }
  sql += ' LIMIT 1';
  const [rows] = await pool.query(sql, params);
  return rows[0] || null;
};

const createRoom = async ({
  name,
  dimensions = null,
  capacity = null,
  description = null,
  included_equipment = null,
  image_url = null,
  day_price = DEFAULT_ROOM_DAY_PRICE,
  night_weekend_price = DEFAULT_ROOM_NIGHT_WEEKEND_PRICE,
  hourly_rate = null,
  pricing_mode = ROOM_PRICING_MODES.FLAT_SESSION,
  status = ROOM_STATUSES.ACTIVE,
}) => {
  const slug = slugify(name);
  const [result] = await pool.query(
    `INSERT INTO rooms
      (name, slug, dimensions, capacity, description, included_equipment, image_url, day_price, night_weekend_price, hourly_rate, pricing_mode, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      name,
      slug,
      dimensions,
      capacity,
      description,
      included_equipment,
      image_url,
      day_price,
      night_weekend_price,
      hourly_rate,
      pricing_mode,
      status,
    ]
  );
  return findById(result.insertId);
};

const updateRoom = async (id, fields) => {
  const allowed = [
    'name',
    'dimensions',
    'capacity',
    'description',
    'included_equipment',
    'image_url',
    'day_price',
    'night_weekend_price',
    'hourly_rate',
    'pricing_mode',
    'status',
  ];

  const updates = [];
  const params = [];

  for (const key of allowed) {
    if (fields[key] !== undefined) {
      updates.push(`${key} = ?`);
      params.push(fields[key]);
      if (key === 'name') {
        updates.push('slug = ?');
        params.push(slugify(fields[key]));
      }
    }
  }

  if (updates.length === 0) {
    return findById(id);
  }

  params.push(id);
  await pool.query(`UPDATE rooms SET ${updates.join(', ')} WHERE id = ?`, params);
  return findById(id);
};

const hasBookings = async (roomId) => {
  const [rows] = await pool.query('SELECT id FROM bookings WHERE room_id = ? LIMIT 1', [roomId]);
  return rows.length > 0;
};

const countUpcomingActiveBookings = async (roomId) => {
  const now = getStudioNowParts();
  const [[{ total }]] = await pool.query(
    `SELECT COUNT(*) AS total
     FROM bookings
     WHERE room_id = ?
       AND status IN (?)
       AND (booking_date > ? OR (booking_date = ? AND end_time > ?))`,
    [roomId, ACTIVE_BOOKING_STATUSES, now.date, now.date, now.time]
  );
  return Number(total || 0);
};

const deleteRoom = async (id) => {
  const [result] = await pool.query('DELETE FROM rooms WHERE id = ?', [id]);
  return result.affectedRows > 0;
};

const getBookedSlotsByDate = async (roomId, bookingDate) => {
  const [rows] = await pool.query(
    `SELECT id, booking_code, start_time, end_time, duration_hours, status
     FROM bookings
     WHERE room_id = ? AND booking_date = ? AND status IN (?)
     ORDER BY start_time ASC`,
    [roomId, bookingDate, ACTIVE_BOOKING_STATUSES]
  );
  return rows;
};

module.exports = {
  findAll,
  findById,
  findByNameOrSlug,
  createRoom,
  updateRoom,
  hasBookings,
  countUpcomingActiveBookings,
  deleteRoom,
  getBookedSlotsByDate,
};
