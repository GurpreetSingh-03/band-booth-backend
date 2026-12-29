const { pool } = require('../config/db');
const { ROLES, USER_STATUSES, BOOKING_STATUSES, REVENUE_BOOKING_STATUSES, PAGINATION } = require('../config/constants');
const { buildPaginationMeta } = require('../utils/pagination');

const findByEmail = async (email) => {
  const [rows] = await pool.query(
    'SELECT id, email, password, role, is_verified, status, created_at, updated_at FROM users WHERE email = ? LIMIT 1',
    [email]
  );
  return rows[0] || null;
};

const findById = async (id) => {
  const [rows] = await pool.query(
    'SELECT id, email, role, is_verified, status, created_at, updated_at FROM users WHERE id = ? LIMIT 1',
    [id]
  );
  return rows[0] || null;
};

const findByIdWithPassword = async (id) => {
  const [rows] = await pool.query(
    'SELECT id, email, password, role, is_verified, status, created_at, updated_at FROM users WHERE id = ? LIMIT 1',
    [id]
  );
  return rows[0] || null;
};

const createUser = async (email, role = ROLES.USER) => {
  const [result] = await pool.query(
    'INSERT INTO users (email, role, status) VALUES (?, ?, ?)',
    [email, role, USER_STATUSES.ACTIVE]
  );
  return {
    id: result.insertId,
    email,
    password: null,
    role,
    is_verified: 0,
    status: USER_STATUSES.ACTIVE,
  };
};

const markVerified = async (userId, isVerified = true) => {
  await pool.query('UPDATE users SET is_verified = ? WHERE id = ?', [isVerified ? 1 : 0, userId]);
};

const setPassword = async (userId, hashedPassword) => {
  await pool.query('UPDATE users SET password = ? WHERE id = ?', [hashedPassword, userId]);
};

const updateStatus = async (userId, status) => {
  await pool.query('UPDATE users SET status = ? WHERE id = ?', [status, userId]);
  return findById(userId);
};

const hasBookings = async (userId) => {
  const [rows] = await pool.query('SELECT id FROM bookings WHERE user_id = ? LIMIT 1', [userId]);
  return rows.length > 0;
};

const deleteUser = async (userId) => {
  const [result] = await pool.query('DELETE FROM users WHERE id = ?', [userId]);
  return result.affectedRows > 0;
};

const CUSTOMER_SORT_COLUMNS = {
  created_at: 'u.created_at',
  email: 'u.email',
  bookings_count: 'COALESCE(stats.bookings_count, 0)',
  total_booked_value: 'COALESCE(stats.total_booked_value, 0)',
  net_collected: 'COALESCE(stats.net_collected, 0)',
  last_booking_date: 'stats.last_booking_date',
};

const findCustomers = async ({
  search = null,
  status = null,
  isVerified = null,
  sortBy = 'created_at',
  sortOrder = 'desc',
  page = PAGINATION.DEFAULT_PAGE,
  limit = PAGINATION.DEFAULT_LIMIT,
  offset = 0,
} = {}) => {
  const conditions = ['u.role = ?'];
  const whereParams = [ROLES.USER];

  if (search) {
    conditions.push('u.email LIKE ?');
    whereParams.push(`%${search}%`);
  }
  if (status) {
    conditions.push('u.status = ?');
    whereParams.push(status);
  }
  if (isVerified !== null && isVerified !== undefined && isVerified !== '') {
    const boolVal = isVerified === true || isVerified === 'true' || isVerified === '1' || isVerified === 1 ? 1 : 0;
    conditions.push('u.is_verified = ?');
    whereParams.push(boolVal);
  }

  const whereSql = conditions.join(' AND ');
  const sortExpr = CUSTOMER_SORT_COLUMNS[sortBy] || CUSTOMER_SORT_COLUMNS.created_at;
  const orderDir = String(sortOrder).toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  const [[countRows], [rows]] = await Promise.all([
    pool.query(`SELECT COUNT(*) AS total FROM users u WHERE ${whereSql}`, whereParams),
    pool.query(
      `SELECT
         u.id,
         u.email,
         u.role,
         u.is_verified,
         u.status,
         u.created_at,
         u.updated_at,
         COALESCE(stats.bookings_count, 0) AS bookings_count,
         COALESCE(stats.active_bookings, 0) AS active_bookings,
         COALESCE(stats.completed_bookings, 0) AS completed_bookings,
         COALESCE(stats.cancelled_bookings, 0) AS cancelled_bookings,
         COALESCE(stats.total_hours, 0) AS total_hours,
         COALESCE(stats.total_booked_value, 0) AS total_booked_value,
         COALESCE(stats.total_paid, 0) AS total_paid,
         COALESCE(stats.total_refunded, 0) AS total_refunded,
         COALESCE(stats.net_collected, 0) AS net_collected,
         stats.last_booking_date
       FROM users u
       LEFT JOIN (
         SELECT
           b.user_id,
           COUNT(*) AS bookings_count,
           SUM(CASE WHEN b.status IN (?, ?) THEN 1 ELSE 0 END) AS active_bookings,
           SUM(CASE WHEN b.status = ? THEN 1 ELSE 0 END) AS completed_bookings,
           SUM(CASE WHEN b.status = ? THEN 1 ELSE 0 END) AS cancelled_bookings,
           COALESCE(SUM(CASE WHEN b.status IN (?) THEN b.duration_hours ELSE 0 END), 0) AS total_hours,
           COALESCE(SUM(CASE WHEN b.status IN (?) THEN b.total_price ELSE 0 END), 0) AS total_booked_value,
           COALESCE(SUM(b.paid_amount), 0) AS total_paid,
           COALESCE(SUM(b.refunded_amount), 0) AS total_refunded,
           COALESCE(SUM(b.paid_amount - b.refunded_amount), 0) AS net_collected,
           MAX(DATE_FORMAT(b.booking_date, '%Y-%m-%d')) AS last_booking_date
         FROM bookings b
         WHERE b.user_id IS NOT NULL
         GROUP BY b.user_id
       ) stats ON stats.user_id = u.id
       WHERE ${whereSql}
       ORDER BY ${sortExpr} ${orderDir}, u.id DESC
       LIMIT ? OFFSET ?`,
      [
        BOOKING_STATUSES.PENDING,
        BOOKING_STATUSES.CONFIRMED,
        BOOKING_STATUSES.COMPLETED,
        BOOKING_STATUSES.CANCELLED,
        REVENUE_BOOKING_STATUSES,
        REVENUE_BOOKING_STATUSES,
        ...whereParams,
        limit,
        offset,
      ]
    ),
  ]);

  const total = Number(countRows[0]?.total || 0);
  const items = rows.map((row) => ({
    id: row.id,
    email: row.email,
    role: row.role,
    is_verified: Boolean(row.is_verified),
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
    stats: {
      bookings_count: Number(row.bookings_count || 0),
      active_bookings: Number(row.active_bookings || 0),
      completed_bookings: Number(row.completed_bookings || 0),
      cancelled_bookings: Number(row.cancelled_bookings || 0),
      total_hours: Number(row.total_hours || 0),
      total_booked_value: Number(Number(row.total_booked_value || 0).toFixed(2)),
      total_paid: Number(Number(row.total_paid || 0).toFixed(2)),
      total_refunded: Number(Number(row.total_refunded || 0).toFixed(2)),
      net_collected: Number(Number(row.net_collected || 0).toFixed(2)),
      last_booking_date: row.last_booking_date || null,
    },
  }));

  return {
    items,
    pagination: buildPaginationMeta({ page, limit, total }),
  };
};

const findCustomerDetail = async (userId) => {
  const [userRows] = await pool.query(
    `SELECT id, email, role, is_verified, status, created_at, updated_at
     FROM users
     WHERE id = ? AND role = ?
     LIMIT 1`,
    [userId, ROLES.USER]
  );

  const user = userRows[0];
  if (!user) return null;

  const [[statsRows], [recentBookings]] = await Promise.all([
    pool.query(
      `SELECT
         COUNT(*) AS bookings_count,
         SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) AS pending_bookings,
         SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) AS confirmed_bookings,
         SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) AS completed_bookings,
         SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) AS cancelled_bookings,
         COALESCE(SUM(CASE WHEN status IN (?) THEN duration_hours ELSE 0 END), 0) AS total_hours,
         COALESCE(SUM(CASE WHEN status = ? THEN total_price ELSE 0 END), 0) AS earned_value,
         COALESCE(SUM(CASE WHEN status IN (?, ?) THEN total_price ELSE 0 END), 0) AS upcoming_booked_value,
         COALESCE(SUM(CASE WHEN status IN (?) THEN total_price ELSE 0 END), 0) AS total_booked_value,
         COALESCE(SUM(paid_amount), 0) AS total_paid,
         COALESCE(SUM(refunded_amount), 0) AS total_refunded,
         COALESCE(SUM(paid_amount - refunded_amount), 0) AS net_collected,
         MIN(DATE_FORMAT(booking_date, '%Y-%m-%d')) AS first_booking_date,
         MAX(DATE_FORMAT(booking_date, '%Y-%m-%d')) AS last_booking_date
       FROM bookings
       WHERE user_id = ?`,
      [
        BOOKING_STATUSES.PENDING,
        BOOKING_STATUSES.CONFIRMED,
        BOOKING_STATUSES.COMPLETED,
        BOOKING_STATUSES.CANCELLED,
        REVENUE_BOOKING_STATUSES,
        BOOKING_STATUSES.COMPLETED,
        BOOKING_STATUSES.PENDING,
        BOOKING_STATUSES.CONFIRMED,
        REVENUE_BOOKING_STATUSES,
        userId,
      ]
    ),
    pool.query(
      `SELECT
         b.id,
         b.booking_code,
         b.booking_source,
         b.room_id,
         COALESCE(r.name, b.room_name_snapshot) AS room_name,
         DATE_FORMAT(b.booking_date, '%Y-%m-%d') AS booking_date,
         b.start_time,
         b.end_time,
         b.duration_hours,
         b.total_price,
         b.payment_status,
         b.paid_amount,
         b.refunded_amount,
         b.status,
         b.created_at
       FROM bookings b
       LEFT JOIN rooms r ON r.id = b.room_id
       WHERE b.user_id = ?
       ORDER BY b.booking_date DESC, b.start_time DESC, b.id DESC
       LIMIT 10`,
      [userId]
    ),
  ]);

  const s = statsRows[0] || {};
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    is_verified: Boolean(user.is_verified),
    status: user.status,
    created_at: user.created_at,
    updated_at: user.updated_at,
    stats: {
      bookings_count: Number(s.bookings_count || 0),
      pending_bookings: Number(s.pending_bookings || 0),
      confirmed_bookings: Number(s.confirmed_bookings || 0),
      completed_bookings: Number(s.completed_bookings || 0),
      cancelled_bookings: Number(s.cancelled_bookings || 0),
      total_hours: Number(s.total_hours || 0),
      earned_value: Number(Number(s.earned_value || 0).toFixed(2)),
      upcoming_booked_value: Number(Number(s.upcoming_booked_value || 0).toFixed(2)),
      total_booked_value: Number(Number(s.total_booked_value || 0).toFixed(2)),
      total_paid: Number(Number(s.total_paid || 0).toFixed(2)),
      total_refunded: Number(Number(s.total_refunded || 0).toFixed(2)),
      net_collected: Number(Number(s.net_collected || 0).toFixed(2)),
      first_booking_date: s.first_booking_date || null,
      last_booking_date: s.last_booking_date || null,
    },
    recent_bookings: recentBookings.map((b) => ({
      ...b,
      total_price: Number(b.total_price),
      paid_amount: Number(b.paid_amount || 0),
      refunded_amount: Number(b.refunded_amount || 0),
    })),
  };
};

module.exports = {
  findByEmail,
  findById,
  findByIdWithPassword,
  createUser,
  markVerified,
  setPassword,
  updateStatus,
  hasBookings,
  deleteUser,
  findCustomers,
  findCustomerDetail,
};
