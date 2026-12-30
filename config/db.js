const dns = require('dns');
if (typeof dns.setDefaultResultOrder === 'function') {
  dns.setDefaultResultOrder('ipv4first');
}

const mysql = require('mysql2/promise');
const { getStudioTimeZone } = require('../utils/booking');

const getDbConnectionConfig = () => {
  const rawUri = (process.env.DB_URI || process.env.DATABASE_URL || '').trim();

  if (rawUri) {
    let parsed;
    try {
      parsed = new URL(rawUri);
    } catch {
      throw new Error('Invalid DB_URI / DATABASE_URL format');
    }

    const database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
    if (!database) {
      throw new Error('DB_URI / DATABASE_URL must include a database name');
    }

    const sslParam = (
      parsed.searchParams.get('ssl-mode') ||
      parsed.searchParams.get('sslmode') ||
      parsed.searchParams.get('ssl') ||
      process.env.DB_SSL ||
      ''
    ).toLowerCase();

    const config = {
      host: parsed.hostname,
      port: Number(parsed.port) || 3306,
      user: decodeURIComponent(parsed.username),
      password: decodeURIComponent(parsed.password),
      database,
      isUri: true,
    };

    if (['true', '1', 'required', 'require', 'verify_ca', 'verify_identity'].includes(sslParam)) {
      config.ssl = { rejectUnauthorized: false };
    }

    return config;
  }

  const config = {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'band-booth',
    isUri: false,
  };

  if (String(process.env.DB_SSL || '').toLowerCase() === 'true') {
    config.ssl = { rejectUnauthorized: false };
  }

  return config;
};

const dbConfig = getDbConnectionConfig();
const connectionLimit =
  Number(process.env.DB_CONNECTION_LIMIT) || (dbConfig.isUri ? 2 : 10);

const TRANSIENT_SOCKET_ERRORS = new Set([
  'ECONNRESET',
  'PROTOCOL_CONNECTION_LOST',
  'EPIPE',
  'ETIMEDOUT',
]);

const pool = mysql.createPool({
  host: dbConfig.host,
  port: dbConfig.port,
  user: dbConfig.user,
  password: dbConfig.password,
  database: dbConfig.database,
  ...(dbConfig.ssl ? { ssl: dbConfig.ssl } : {}),
  timezone: 'Z',
  dateStrings: ['DATE', 'TIME'],
  waitForConnections: true,
  connectionLimit,
  maxIdle: connectionLimit,
  idleTimeout: 60000,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
  connectTimeout: 15000,
  queueLimit: 0,
});

// Retry stateless pool.query / pool.execute once if a cloud MySQL proxy drops an idle socket
const rawQuery = pool.query.bind(pool);
pool.query = async (...args) => {
  try {
    return await rawQuery(...args);
  } catch (err) {
    if (TRANSIENT_SOCKET_ERRORS.has(err?.code)) {
      return rawQuery(...args);
    }
    throw err;
  }
};

const testConnection = async () => {
  await pool.query('SELECT 1');
  // Lazy-require Setting after ping reuses the pooled socket cleanly
  const Setting = require('../models/setting.model');
  await Setting.getSettingsMap();
  const studioTimeZone = getStudioTimeZone();
  console.log(
    `Connected to MySQL database "${dbConfig.database}" at ${dbConfig.host}:${dbConfig.port} (Studio Timezone: ${studioTimeZone})`
  );
};

module.exports = { pool, testConnection, getDbConnectionConfig };
