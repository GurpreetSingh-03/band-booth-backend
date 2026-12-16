const { pool } = require('../config/db');
const { OTP_TYPES, OTP_EXPIRY_MINUTES } = require('../config/constants');

const invalidatePreviousOtps = async (userId, type = OTP_TYPES.REGISTRATION) => {
  await pool.query(
    'UPDATE otp_logs SET is_used = TRUE WHERE user_id = ? AND type = ? AND is_used = FALSE',
    [userId, type]
  );
};

const createOtpLog = async ({
  userId,
  otp,
  type = OTP_TYPES.REGISTRATION,
  expiresInMinutes = OTP_EXPIRY_MINUTES,
}) => {
  const [result] = await pool.query(
    `INSERT INTO otp_logs (user_id, otp, type, expires_at)
     VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE))`,
    [userId, otp, type, expiresInMinutes]
  );
  return result.insertId;
};

const findLatestUnusedOtp = async (userId, type = OTP_TYPES.REGISTRATION) => {
  const [rows] = await pool.query(
    `SELECT id, user_id, otp, type, is_used, expires_at,
            (expires_at > NOW()) AS is_not_expired
     FROM otp_logs
     WHERE user_id = ? AND type = ? AND is_used = FALSE
     ORDER BY id DESC
     LIMIT 1`,
    [userId, type]
  );
  return rows[0] || null;
};

const markOtpUsed = async (otpLogId) => {
  await pool.query('UPDATE otp_logs SET is_used = TRUE WHERE id = ?', [otpLogId]);
};

module.exports = {
  invalidatePreviousOtps,
  createOtpLog,
  findLatestUnusedOtp,
  markOtpUsed,
};
