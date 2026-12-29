require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

const initDb = async () => {
  const schemaPath = path.join(__dirname, '..', 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');

  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    multipleStatements: true,
  });

  try {
    await connection.query(sql);

    const dbName = process.env.DB_NAME || 'band-booth';
    await connection.changeUser({ database: dbName });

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

    console.log(`Database "${dbName}" initialized successfully.`);
  } finally {
    await connection.end();
  }
};

initDb().catch((err) => {
  console.error('Database initialization failed:', err.message || err);
  process.exit(1);
});
