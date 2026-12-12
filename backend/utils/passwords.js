const bcrypt = require('bcryptjs');

const COST = 12;
const MIN_LENGTH = 8;
const MAX_LENGTH = 100;

/* A fixed hash. Unknown usernames are compared against it, so a failed
   login takes about the same time as a known username with a wrong password. */
const DUMMY_HASH = bcrypt.hashSync('biftu-timing-equalizer', COST);

function passwordProblem(password, minLength = MIN_LENGTH) {
  if (typeof password !== 'string') return 'Password is required.';
  if (password.length < minLength) return `Password must have at least ${minLength} characters.`;
  if (password.length > MAX_LENGTH) return `Password must have at most ${MAX_LENGTH} characters.`;
  return null;
}

async function hashPassword(password) {
  return bcrypt.hash(password, COST);
}

async function verifyPassword(password, hash) {
  return bcrypt.compare(password, hash || DUMMY_HASH);
}

async function burnTime(password) {
  await bcrypt.compare(password, DUMMY_HASH);
}

module.exports = { passwordProblem, hashPassword, verifyPassword, burnTime };
