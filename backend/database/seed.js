/*
 * Biftu Pharmacy Management System
 * Seed: one administrator account only.
 *
 * Usage: node database/seed.js
 * Requires the migrations to be applied first (npm run db:migrate).
 *
 * This seed does not create medicines, suppliers, categories, customers
 * or any other business record. Real records are entered by the pharmacy.
 */
require('dotenv').config();

const bcrypt = require('bcryptjs');
const { pool } = require('../src/config/db');

const USERNAME_PATTERN = /^[A-Za-z0-9._-]{3,60}$/;

async function main() {
  const username = (process.env.ADMIN_USERNAME || 'admin').trim();
  const password = process.env.ADMIN_PASSWORD || 'Biftu@2026';
  const fullName = (process.env.ADMIN_FULL_NAME || 'Pharmacy Owner').trim();

  if (!USERNAME_PATTERN.test(username)) {
    throw new Error('ADMIN_USERNAME must be 3 to 60 characters: letters, numbers, dot, dash or underscore.');
  }
  if (password.length < 8) {
    throw new Error('ADMIN_PASSWORD must have at least 8 characters.');
  }

  const [roleRows] = await pool.query('SELECT id FROM roles WHERE name = ?', ['owner']);
  if (roleRows.length === 0) {
    throw new Error('The roles table is empty. Run "npm run db:migrate" first.');
  }
  const roleId = roleRows[0].id;

  const [existing] = await pool.query('SELECT id FROM users WHERE username = ?', [username]);
  if (existing.length > 0) {
    console.log(`Admin account "${username}" already exists. Nothing changed.`);
    return;
  }

  const hash = await bcrypt.hash(password, 12);
  await pool.query(
    `INSERT INTO users (full_name, username, password_hash, role_id, is_active, must_change_password)
     VALUES (?, ?, ?, ?, 1, 1)`,
    [fullName, username, hash, roleId]
  );

  await pool.query(
    `INSERT INTO audit_logs (actor_type, actor_id, action, entity, new_values)
     VALUES ('system', NULL, 'admin.seed', 'users', ?)`,
    [JSON.stringify({ username, role: 'owner' })]
  );

  console.log('Admin account created.');
  console.log(`  Username: ${username}`);
  console.log(`  Role:     owner`);
  console.log('  Password: the value of ADMIN_PASSWORD (default: Biftu@2026)');
  console.log('  The account must change its password after the first sign in.');

  if (!process.env.ADMIN_PASSWORD) {
    console.log('\nWARNING: the default password is in use. Set ADMIN_PASSWORD before production.');
  }
}

main()
  .catch((err) => {
    console.error('Seed failed.');
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
