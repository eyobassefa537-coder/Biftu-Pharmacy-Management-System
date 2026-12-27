/*
 * Biftu Pharmacy Management System
 * Migration runner.
 *
 * Usage:
 *   node database/migrate.js            apply all pending migrations
 *   node database/migrate.js --status   show applied and pending migrations
 *
 * The runner creates the database if it does not exist, then creates the
 * schema_migrations table, then applies each .sql file in migrations/
 * in file-name order. An applied migration is never changed: if its checksum
 * differs, the runner stops and asks for a new migration file instead.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
require('dotenv').config();

const mysql = require('mysql2/promise');

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');
const ENV_PATH = path.join(__dirname, '..', '.env');

const CONNECTION_ERRORS = [
  'ECONNREFUSED',
  'ENOTFOUND',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ER_ACCESS_DENIED_ERROR',
  'ER_DBACCESS_DENIED_ERROR',
  'ER_BAD_DB_ERROR',
];

function databaseName() {
  const name = process.env.DB_NAME || 'biftu_pharmacy';
  if (!/^[A-Za-z0-9_]+$/.test(name)) {
    throw new Error('DB_NAME may only use letters, numbers and underscore.');
  }
  return name;
}

function checksum(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

async function main() {
  const showStatus = process.argv.includes('--status');
  const dbName = databaseName();

  if (!fs.existsSync(ENV_PATH)) {
    console.warn(`No .env file at ${ENV_PATH}. Using the current environment values and defaults.`);
  }

  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  if (files.length === 0) {
    throw new Error(`No .sql files found in ${MIGRATIONS_DIR}.`);
  }

  const host = process.env.DB_HOST || '127.0.0.1';
  const isLocalHost = host === '127.0.0.1' || host === 'localhost' || host === '::1';

  const conn = await mysql.createConnection({
    host,
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    multipleStatements: true,
    
     charset: 'utf8mb4',
     ssl: isLocalHost
      ? undefined
     : {
      minVersion: 'TLSv1.2',
      rejectUnauthorized: true,
       },
       allowPublicKeyRetrieval: isLocalHost,


  });

  try {
    try {
      await conn.query(
        `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
      );
    } catch (err) {
      /* The app user has rights on one database only, so it cannot create
         that database. Point to the one place that holds the SQL. */
      if (err.code === 'ER_DBACCESS_DENIED_ERROR') {
        throw new Error(
          `${process.env.DB_USER} cannot create the database "${dbName}".\n` +
            'A MySQL admin must create it once as root. Run section 4 of docs/install.md.'
        );
      }
      throw err;
    }
    await conn.query(`USE \`${dbName}\``);
    await conn.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        filename VARCHAR(200) NOT NULL,
        checksum CHAR(64) NOT NULL,
        applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_migrations_filename (filename)
      ) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci
    `);

    const [appliedRows] = await conn.query(
      'SELECT filename, checksum FROM schema_migrations ORDER BY filename'
    );
    const applied = new Map(appliedRows.map((row) => [row.filename, row]));
    const onDisk = new Set(files);

    for (const row of appliedRows) {
      if (!onDisk.has(row.filename)) {
        console.warn(
          `WARNING: ${row.filename} is recorded as applied but is not in ${MIGRATIONS_DIR}.`
        );
      }
    }

    let pending = 0;

    for (const file of files) {
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
      const sum = checksum(sql);
      const record = applied.get(file);

      if (record) {
        if (record.checksum !== sum) {
          throw new Error(
            `Migration ${file} was changed after it was applied.\n` +
              'Restore the file, or add a new migration instead of editing this one.'
          );
        }
        if (showStatus) console.log(`applied  ${file}`);
        continue;
      }

      pending += 1;
      if (showStatus) {
        console.log(`pending  ${file}`);
        continue;
      }

      console.log(`applying ${file} ...`);
      await conn.query(sql);
      await conn.query('INSERT INTO schema_migrations (filename, checksum) VALUES (?, ?)', [file, sum]);
      console.log(`applied  ${file}`);
    }

    if (showStatus) {
      console.log(`\nDatabase: ${dbName}`);
      console.log(`${appliedRows.length} applied, ${pending} pending.`);
      return;
    }

    console.log(`\nDatabase "${dbName}" is up to date. ${pending} migration(s) applied.`);
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error('\nMigration failed.');
  console.error(err.message);

  if (CONNECTION_ERRORS.includes(err.code)) {
    console.error(
      '\nCheck that MySQL is running and that DB_HOST, DB_PORT, DB_USER, DB_PASSWORD and DB_NAME in backend/.env are correct.'
    );
  }

  process.exit(1);
});
