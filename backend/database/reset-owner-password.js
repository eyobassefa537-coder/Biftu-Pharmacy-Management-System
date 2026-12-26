/*
 * Local administrator recovery, from the terminal.
 *
 * Usage (in the backend folder):
 *   npm run owner:password               interactive recovery
 *   npm run owner:password -- --list     show the owner accounts, no secrets
 *
 * What it does:
 *   1. lists the owner accounts: username, active, 2FA, locked, last sign-in
 *   2. asks which owner to recover
 *   3. asks for a new username (Enter keeps the current one)
 *   4. asks for a new password twice, with no characters shown
 *   5. stores only a bcrypt hash, unlocks the account and removes old sessions
 *   6. writes the change to the audit log
 *
 * It changes an existing owner in place. It never creates an account and it
 * never deletes business records. The password is never printed, never put
 * in a command line, and never written to a file.
 */
require('dotenv').config();

const readline = require('readline');
const { pool } = require('../config/db');
const ownerRecovery = require('../services/ownerRecoveryService');
const { STAFF_MIN_LENGTH } = require('../utils/passwords');

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) =>
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    })
  );
}

/* Typed characters are not shown, and the shell history keeps no copy. */
function askHidden(question) {
  return new Promise((resolve) => {
    process.stdout.write(question);
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = () => {};
    rl.question('', (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
  });
}

function printOwners(owners) {
  if (owners.length === 0) {
    console.log('There is no owner account in this database.');
    console.log('Create the first owner at http://127.0.0.1:4000/setup.html');
    return;
  }
  console.log('Owner accounts (no password data is shown):');
  owners.forEach((owner) => {
    const state = [
      owner.is_active ? 'active' : 'DISABLED',
      owner.totp_enabled ? '2FA on' : '2FA off',
      owner.locked ? 'LOCKED' : 'not locked',
      owner.must_change_password ? 'must change password' : 'password set',
    ].join(', ');
    const last = owner.last_login_at ? String(owner.last_login_at).replace('T', ' ').slice(0, 16) : 'never';
    console.log(`  - ${owner.username}  [${state}]  last sign-in: ${last}`);
  });
}

async function main() {
  const owners = await ownerRecovery.listOwners();

  if (process.argv.includes('--list')) {
    printOwners(owners);
    return;
  }

  printOwners(owners);
  if (owners.length === 0) return;

  const currentName = await ask('\nOwner username to recover: ');
  if (!currentName) throw new Error('No username given.');

  const chosen = owners.find((owner) => owner.username.toLowerCase() === currentName.toLowerCase());
  if (!chosen) {
    throw new Error('That username is not an owner account. Run with --list to see the owners.');
  }

  const newNameRaw = await ask(`New username (press Enter to keep "${chosen.username}"): `);
  const newName = newNameRaw || chosen.username;

  console.log(
    `\nChoose a new password for "${newName}".`
  );
  console.log(
    `It needs at least ${STAFF_MIN_LENGTH} characters, with an uppercase letter, a lowercase letter, a number and a symbol.`
  );

  const password = await askHidden('New password: ');
  const again = await askHidden('Type the new password again: ');
  if (password !== again) throw new Error('The two passwords are not the same.');

  let disableTwoFactor = false;
  if (chosen.totp_enabled) {
    const answer = await ask(
      '\nThis account uses two-factor authentication. Turn it off so you can sign in with the password only? (yes/no): '
    );
    disableTwoFactor = /^y/i.test(answer);
  }

  const result = await ownerRecovery.recover({
    username: chosen.username,
    newUsername: newName,
    newPassword: password,
    disableTwoFactor,
  });

  console.log('\nRecovery complete.');
  console.log(`Username: ${result.username}`);
  console.log('Password: stored as a bcrypt hash only. It is not shown here.');
  if (result.two_factor_disabled) console.log('Two-factor authentication is now off for this account.');
  console.log('Other staff sessions were closed.');
  console.log('Sign in at http://127.0.0.1:4000 with the new username and password.');
}

main()
  .catch((err) => {
    console.error('STOP:', err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
