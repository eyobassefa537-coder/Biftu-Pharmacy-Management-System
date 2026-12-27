const mysql = require('mysql2/promise');

const host = process.env.DB_HOST || '127.0.0.1';

const isLocalHost =
  host === '127.0.0.1' ||
  host === 'localhost' ||
  host === '::1';

const pool = mysql.createPool({
  host,
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'biftu_pharmacy',

  waitForConnections: true,
  connectionLimit: process.env.NODE_ENV === 'test' ? 1 : 10,
  queueLimit: 0,
  connectTimeout: 15000,

  decimalNumbers: true,
  dateStrings: true,
  charset: 'utf8mb4',

  // TLS required for TiDB Cloud public connections
  ssl: isLocalHost
    ? undefined
    : {
        minVersion: 'TLSv1.2',
        rejectUnauthorized: true,
      },

  allowPublicKeyRetrieval:
    isLocalHost && process.env.NODE_ENV !== 'production',
});

async function ping() {
  let conn;

  try {
    conn = await pool.getConnection();
    await conn.ping();
    return true;
  } catch (err) {
    console.error('Database connection error:', err.message);
    return false;
  } finally {
    if (conn) {
      conn.release();
    }
  }
}

module.exports = { pool, ping };