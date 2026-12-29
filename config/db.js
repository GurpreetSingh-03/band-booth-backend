const mysql = require('mysql2/promise');
const { getStudioTimeZone } = require('../utils/booking');

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'band-booth',
  timezone: 'Z',
  dateStrings: ['DATE', 'TIME'],
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

const testConnection = async () => {
  const connection = await pool.getConnection();
  try {
    await connection.ping();
    // Lazy-require Setting to avoid circular dependency while loading studio rules into runtime cache
    const Setting = require('../models/setting.model');
    await Setting.getSettingsMap();
    const studioTimeZone = getStudioTimeZone();
    console.log(
      `Connected to MySQL database "${process.env.DB_NAME || 'band-booth'}" (Studio Timezone: ${studioTimeZone})`
    );
  } finally {
    connection.release();
  }
};

module.exports = { pool, testConnection };
