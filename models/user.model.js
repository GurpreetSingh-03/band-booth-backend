const { pool } = require('../config/db');
const { ROLES } = require('../config/constants');

const findByEmail = async (email) => {
  const [rows] = await pool.query(
    'SELECT id, email, password, role, is_verified, created_at, updated_at FROM users WHERE email = ? LIMIT 1',
    [email]
  );
  return rows[0] || null;
};

const findById = async (id) => {
  const [rows] = await pool.query(
    'SELECT id, email, role, is_verified, created_at, updated_at FROM users WHERE id = ? LIMIT 1',
    [id]
  );
  return rows[0] || null;
};

const createUser = async (email, role = ROLES.USER) => {
  const [result] = await pool.query('INSERT INTO users (email, role) VALUES (?, ?)', [email, role]);
  return { id: result.insertId, email, password: null, role, is_verified: 0 };
};

const markVerified = async (userId, isVerified = true) => {
  await pool.query('UPDATE users SET is_verified = ? WHERE id = ?', [isVerified ? 1 : 0, userId]);
};

const setPassword = async (userId, hashedPassword) => {
  await pool.query('UPDATE users SET password = ? WHERE id = ?', [hashedPassword, userId]);
};

module.exports = {
  findByEmail,
  findById,
  createUser,
  markVerified,
  setPassword,
};
