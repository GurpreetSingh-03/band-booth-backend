const { pool } = require('../config/db');
const { ROLES, USER_STATUSES } = require('../config/constants');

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

module.exports = {
  findByEmail,
  findById,
  createUser,
  markVerified,
  setPassword,
  updateStatus,
  hasBookings,
  deleteUser,
};
