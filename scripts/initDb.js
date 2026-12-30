require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const { getDbConnectionConfig } = require('../config/db');

const initDb = async () => {
  const dbConfig = getDbConnectionConfig();
  const schemaPath = path.join(__dirname, '..', 'schema.sql');
  const rawSql = fs.readFileSync(schemaPath, 'utf8');

  // Remove hardcoded CREATE DATABASE / USE statements so initDb works for both local & managed URI databases
  const tableAndSeedSql = rawSql
    .replace(/^\s*CREATE\s+DATABASE\b[\s\S]*?;\s*/i, '')
    .replace(/^\s*USE\s+`?[^`;\r\n]+`?\s*;\s*/i, '');

  const connection = await mysql.createConnection({
    host: dbConfig.host,
    port: dbConfig.port,
    user: dbConfig.user,
    password: dbConfig.password,
    ...(dbConfig.isUri ? { database: dbConfig.database } : {}),
    ...(dbConfig.ssl ? { ssl: dbConfig.ssl } : {}),
    multipleStatements: true,
  });

  try {
    if (!dbConfig.isUri) {
      await connection.query(
        `CREATE DATABASE IF NOT EXISTS \`${dbConfig.database.replace(/`/g, '')}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
      );
      await connection.changeUser({ database: dbConfig.database });
    }

    await connection.query(tableAndSeedSql);

    // Ensure existing otp_logs tables support forgot_password and verified_at upgrades idempotently
    await connection.query(
      "ALTER TABLE otp_logs MODIFY COLUMN type ENUM('registration', 'forgot_password') NOT NULL DEFAULT 'registration'"
    );
    const [verifiedAtCol] = await connection.query("SHOW COLUMNS FROM otp_logs LIKE 'verified_at'");
    if (verifiedAtCol.length === 0) {
      await connection.query('ALTER TABLE otp_logs ADD COLUMN verified_at DATETIME NULL AFTER is_used');
    }

    const adminEmail = process.env.ADMIN_EMAIL || 'bandboothadmin@gmail.com';
    const adminPassword = process.env.ADMIN_DEFAULT_PASSWORD || '12345678';
    const [existingAdmins] = await connection.query(
      'SELECT id FROM users WHERE email = ? LIMIT 1',
      [adminEmail]
    );

    if (existingAdmins.length === 0) {
      const hash = await bcrypt.hash(adminPassword, 10);
      await connection.query(
        'INSERT INTO users (email, password, role, is_verified, status) VALUES (?, ?, ?, 1, ?)',
        [adminEmail, hash, 'admin', 'active']
      );
      console.log(`Seeded default admin account: ${adminEmail}`);
    }

    console.log(
      `Database "${dbConfig.database}" at ${dbConfig.host}:${dbConfig.port} initialized successfully.`
    );
  } finally {
    await connection.end();
  }
};

initDb().catch((err) => {
  console.error('Database initialization failed:', err.message || err);
  process.exit(1);
});
