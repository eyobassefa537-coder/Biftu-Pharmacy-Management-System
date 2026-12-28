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
 * in file-name order. An applied migration is never changed. If its checksum
 * differs, the runner stops and asks for a new migration file instead, unless
 * the old checksum is one of the known TiDB-compatibility rewrites below.
 *
 * Statements are executed one at a time. A statement that adds a column, key
 * or constraint that already exists is skipped, so a migration that stopped
 * halfway can run again without touching existing rows. This is how a partial
 * 005 or 006 on production is repaired safely.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const BACKEND_ROOT = path.join(__dirname, '..');
require('dotenv').config({ path: path.join(BACKEND_ROOT, '.env') });

const mysql = require('mysql2/promise');

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

/* Older checksums of migration files that were rewritten to make the DDL
   work on TiDB (one change per ALTER statement). The SQL effect did not
   change. A database that applied the old text is accepted, and its recorded
   checksum is moved to the current file. */
const LEGACY_CHECKSUMS = {
  '004_medicine_code_and_sale_key.sql': [
    '31c90e7afdfcac6ab14e4ca8b0c88e951f21942c9acaa50e1fa7e6a1e594837d',
  ],
  '005_returns_and_refunds.sql': [
    '92dcd6bbfedf7108aa6c3db3c38635b708c216f8a88a4eb24d17e235c6f4ae3d',
  ],
  '006_integrity_keys_and_checks.sql': [
    '920ac4ef7bf431bf84938085ff2e706b41b5aee06b018279ed902130fcc96d37',
  ],
  '007_security_hardening.sql': [
    'ba82414a15e3676716c8be82cdec9cdeac70ddd6810e2bdacd062e2327c8e126',
  ],
  '009_vat_tin_analytics.sql': [
    'e95b19399c065d8d18f62a53f14c77557748b828c2fd31d9f2afb2e8705af4a0',
  ],
  '011_bank_transfer_and_order_workflow.sql': [
    '6b734d5a90b43922c9ee8247801d5a448e2994ed2b9b4980674402eb6a64623c',
  ],
  '012_offline_sync.sql': [
    '86a2e4ef5650d127515f14af7d10eb5063a6127e5b1cf7efd556a4d1658375bd',
  ],
  '013_delivery_settings.sql': [
    '8bab4d187f6177ecf6c9d7efd72e8edb7df8c95b61752c06d8550914ceb00415',
  ],
  '014_order_fulfillment.sql': [
    '55b129f30e48d46a6a9f2f6cd9be1689a410be56c682700d4af74dd8382fe039',
  ],
};

/* A re-run of an additive DDL statement that already took effect on the
   database. The object is present, so the statement is safe to skip. */
const ALREADY_APPLIED_CODES = new Set([
  'ER_DUP_FIELDNAME',
  'ER_DUP_KEYNAME',
  'ER_FK_DUP_NAME',
  'ER_CHECK_CONSTRAINT_DUP_NAME',
]);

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

function connectionOptions(extra = {}) {
  const host = process.env.DB_HOST || '127.0.0.1';
  const isLocalHost = host === '127.0.0.1' || host === 'localhost' || host === '::1';

  return {
    host,
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    charset: 'utf8mb4',
    ssl: isLocalHost
      ? undefined
      : {
          minVersion: 'TLSv1.2',
          rejectUnauthorized: true,
        },
    allowPublicKeyRetrieval: isLocalHost,
    ...extra,
  };
}

/* Split a migration file into single SQL statements. Comments, quotes and
   backticks are respected, so a semicolon inside a string or comment stays
   part of its statement. */
function splitStatements(sql) {
  const statements = [];
  let current = '';
  let quote = null;
  let lineComment = false;
  let blockComment = false;

  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (lineComment) {
      current += ch;
      if (ch === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      current += ch;
      if (ch === '*' && next === '/') {
        current += next;
        i += 1;
        blockComment = false;
      }
      continue;
    }
    if (quote) {
      current += ch;
      if (ch === '\\') {
        current += next || '';
        i += 1;
        continue;
      }
      if (ch === quote) {
        if (next === quote) {
          current += next;
          i += 1;
          continue;
        }
        quote = null;
      }
      continue;
    }

    if (ch === '-' && next === '-' && (i + 2 >= sql.length || /\s/.test(sql[i + 2]))) {
      lineComment = true;
      current += ch;
      continue;
    }
    if (ch === '#') {
      lineComment = true;
      current += ch;
      continue;
    }
    if (ch === '/' && next === '*') {
      blockComment = true;
      current += ch + next;
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === ';') {
      if (current.trim()) statements.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }

  if (current.trim()) statements.push(current.trim());
  return statements;
}

function isAdditiveDdl(statement) {
  const body = statement
    .replace(/^\s*(?:--[^\n]*\n|\/\*[\s\S]*?\*\/|#[^\n]*\n|\s)+/g, '')
    .trim();
  return /^(?:ALTER\s+TABLE|CREATE\s+(?:UNIQUE\s+)?INDEX)\b/i.test(body);
}

function alreadyApplied(err, statement) {
  if (!err || !isAdditiveDdl(statement)) return false;
  if (ALREADY_APPLIED_CODES.has(err.code)) return true;
  return /duplicate\s+(?:column|key|index|foreign key|check|constraint)|already exists/i.test(
    String(err.message || '')
  );
}

async function runMigrations({ showStatus = false, log = console.log } = {}) {
  const dbName = databaseName();

  if (!fs.existsSync(path.join(BACKEND_ROOT, '.env'))) {
    console.warn(`No .env file at ${path.join(BACKEND_ROOT, '.env')}. Using the current environment values and defaults.`);
  }

  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  if (files.length === 0) {
    throw new Error(`No .sql files found in ${MIGRATIONS_DIR}.`);
  }

  const conn = await mysql.createConnection(connectionOptions({ multipleStatements: false }));

  try {
    try {
      await conn.query(
        `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
      );
    } catch (err) {
      /* A hosted database user (TiDB Cloud and similar) has rights on one
         existing database only. Continue if that database can be opened. */
      if (err.code !== 'ER_DBACCESS_DENIED_ERROR') throw err;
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
          const legacy = LEGACY_CHECKSUMS[file] || [];
          if (!legacy.includes(record.checksum)) {
            throw new Error(
              `Migration ${file} was changed after it was applied.\n` +
                'Restore the file, or add a new migration instead of editing this one.'
            );
          }
          await conn.query('UPDATE schema_migrations SET checksum = ? WHERE filename = ?', [sum, file]);
          log(`restamped ${file} (SQL rewritten for TiDB parity; schema unchanged)`);
        }
        if (showStatus) log(`applied  ${file}`);
        continue;
      }

      pending += 1;
      if (showStatus) {
        log(`pending  ${file}`);
        continue;
      }

      log(`applying ${file} ...`);
      for (const statement of splitStatements(sql)) {
        try {
          await conn.query(statement);
        } catch (err) {
          if (alreadyApplied(err, statement)) {
            log('  already present, skipped');
            continue;
          }
          throw new Error(`Migration ${file} failed: ${err.message}`);
        }
      }
      await conn.query('INSERT INTO schema_migrations (filename, checksum) VALUES (?, ?)', [file, sum]);
      log(`applied  ${file}`);
    }

    if (showStatus) {
      log(`\nDatabase: ${dbName}`);
      log(`${appliedRows.length} applied, ${pending} pending.`);
      return { applied: appliedRows.length, pending };
    }

    log(`\nDatabase "${dbName}" is up to date. ${pending} migration(s) applied.`);
    return { applied: appliedRows.length + pending, pending };
  } finally {
    await conn.end();
  }
}

if (require.main === module) {
  runMigrations({ showStatus: process.argv.includes('--status') }).catch((err) => {
    console.error('\nMigration failed.');
    console.error(err.message);

    if (CONNECTION_ERRORS.includes(err.code)) {
      console.error(
        '\nCheck that MySQL is running and that DB_HOST, DB_PORT, DB_USER, DB_PASSWORD and DB_NAME in backend/.env are correct.'
      );
    }

    process.exit(1);
  });
}

module.exports = { runMigrations, splitStatements, checksum, LEGACY_CHECKSUMS };
