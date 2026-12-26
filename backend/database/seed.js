/*
 * Biftu Pharmacy Management System
 * Seed: one administrator account only.
 *
 * Usage: node database/seed.js
 * Requires the migrations to be applied first (npm run db:migrate).
 *
 * The password comes from ADMIN_PASSWORD. There is no default password.
 * When ADMIN_PASSWORD is empty, nothing is created and the setup page
 * (/setup.html) makes the first owner instead.
 *
 * This seed does not create medicines, suppliers, categories, customers
 * or any other business record. Real records are entered by the pharmacy.
 */
require('dotenv').config();

const { pool } = require('../config/db');
const { hashPassword, passwordProblem } = require('../utils/passwords');

const USERNAME_PATTERN = /^[A-Za-z0-9._-]{3,60}$/;
const MIN_PASSWORD_LENGTH = 12;

async function main() {
  const username = (process.env.ADMIN_USERNAME || '').trim();
  const password = process.env.ADMIN_PASSWORD || '';
  const fullName = (process.env.ADMIN_FULL_NAME || 'Pharmacy Owner').trim();

  const [roleRows] = await pool.query('SELECT id FROM roles WHERE name = ?', ['owner']);
  if (roleRows.length === 0) {
    throw new Error('The roles table is empty. Run "npm run db:migrate" first.');
  }
  const roleId = roleRows[0].id;

  const [owners] = await pool.query(
    `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
      WHERE r.name = 'owner' AND u.is_active = 1 LIMIT 1`
  );
  if (owners.length > 0) {
    console.log('An owner account already exists. Nothing changed.');
    return;
  }

  /* No password in the environment: the setup page makes the owner. */
  if (!password) {
    console.log('ADMIN_PASSWORD is empty, so no owner account was created.');
    console.log('Open http://127.0.0.1:4000/setup.html to create the first owner.');
    return;
  }

  if (!USERNAME_PATTERN.test(username)) {
    throw new Error('ADMIN_USERNAME must be 3 to 60 characters: letters, numbers, dot, dash or underscore.');
  }
  const problem = passwordProblem(password, { username, fullName });
  if (problem) {
    throw new Error(`ADMIN_PASSWORD: ${problem}`);
  }

  const hash = await hashPassword(password);
  await pool.query(
    `INSERT INTO users (full_name, username, password_hash, role_id, is_active,
                        must_change_password, password_changed_at)
     VALUES (?, ?, ?, ?, 1, 1, NOW())`,
    [fullName, username, hash, roleId]
  );

  await pool.query(
    `INSERT INTO audit_logs (actor_type, actor_id, action, entity, new_values)
     VALUES ('system', NULL, 'admin.seed', 'users', ?)`,
    [JSON.stringify({ username, role: 'owner' })]
  );

  console.log('Admin account created.');
  console.log(`  Username: ${username}`);
  console.log('  Role:     owner');
  console.log('  Password: the value of ADMIN_PASSWORD');
  console.log('  The account must change its password after the first sign in.');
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
