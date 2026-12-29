const { pool } = require('../config/db');
const { PAGINATION } = require('../config/constants');
const { buildPaginationMeta } = require('../utils/pagination');

const findById = async (id) => {
  const [rows] = await pool.query(
    'SELECT id, name, email, phone, message, created_at FROM contacts WHERE id = ? LIMIT 1',
    [id]
  );
  return rows[0] || null;
};

const createContact = async ({ name, email, phone = null, message }) => {
  const [result] = await pool.query(
    'INSERT INTO contacts (name, email, phone, message) VALUES (?, ?, ?, ?)',
    [name, email, phone, message]
  );
  return findById(result.insertId);
};

const findAll = async ({
  search = null,
  page = PAGINATION.DEFAULT_PAGE,
  limit = PAGINATION.DEFAULT_LIMIT,
  offset = 0,
} = {}) => {
  const conditions = [];
  const params = [];

  if (search) {
    const like = `%${search}%`;
    conditions.push('(name LIKE ? OR email LIKE ? OR phone LIKE ? OR message LIKE ?)');
    params.push(like, like, like, like);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM contacts ${where}`, params);
  const [rows] = await pool.query(
    `SELECT id, name, email, phone, message, created_at
     FROM contacts
     ${where}
     ORDER BY created_at DESC, id DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return {
    items: rows,
    pagination: buildPaginationMeta({ page, limit, total }),
  };
};

module.exports = {
  findById,
  createContact,
  findAll,
};
