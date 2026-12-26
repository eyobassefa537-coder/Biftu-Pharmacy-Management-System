const mysql = require('mysql2/promise');

const host = process.env.DB_HOST || '127.0.0.1';
const isLocalHost = host === '127.0.0.1' || host === 'localhost' || host === '::1';

const pool = mysql.createPool({
  host,
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'biftu_pharmacy',
  waitForConnections: true,
  connectionLimit: process.env.NODE_ENV === 'test' ? 1 : 10,
  queueLimit: 0,
  connectTimeout: 5000,
  decimalNumbers: true,
  dateStrings: true,
  charset: 'utf8mb4',
  // MySQL 8 sha256_password needs the key on a non-TLS link. The key comes
  // from the same computer, so this is safe here and stays off remotely.
  allowPublicKeyRetrieval: isLocalHost && process.env.NODE_ENV !== 'production',
});

async function ping() {
  try {
    const conn = await pool.getConnection();
    await conn.ping();
    conn.release();
    return true;
  } catch (err) {
    return false;
  }
}

module.exports = { pool, ping };
