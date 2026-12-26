const bcrypt = require('bcryptjs');

const COST = 12;

/* Staff passwords need 12 characters. Customer passwords need 10. */
const STAFF_MIN_LENGTH = 12;
const CUSTOMER_MIN_LENGTH = 10;

/* bcrypt reads at most 72 bytes. A longer password would only look stronger. */
const MAX_BYTES = 72;

/* A fixed hash. Unknown usernames are compared against it, so a failed
   login takes about the same time as a known username with a wrong password. */
const DUMMY_HASH = bcrypt.hashSync('biftu-timing-equalizer', COST);

/*
 * Easily guessed passwords. The check ignores case and punctuation, so
 * "Password123!" and "pass-word123" both match "password123".
 */
const COMMON_PASSWORDS = [
  'password', 'password1', 'password12', 'password123', 'password1234',
  'passw0rd', 'p@ssword', 'p@ssw0rd', 'passpass', 'passwordpassword',
  '123456', '1234567', '12345678', '123456789', '1234567890', '12345678901',
  '123456789012', '0123456789', '0987654321', '11111111', '22222222',
  '00000000', '99999999', '12121212', '11223344', '123123123',
  'qwerty', 'qwertyui', 'qwerty123', 'qwertyuiop', 'asdfghjk', 'asdfghjkl',
  'zxcvbnm', 'zxcvbnm123', 'qazwsx', '1q2w3e4r', '1qaz2wsx', 'zaq12wsx',
  'admin', 'admin123', 'admin1234', 'administrator', 'root', 'root123',
  'welcome', 'welcome1', 'welcome123', 'letmein', 'letmein123', 'login',
  'abc123', 'abcd1234', 'abcdef12', 'abcdefgh', 'iloveyou', 'monkey',
  'dragon', 'sunshine', 'princess', 'football', 'baseball', 'superman',
  'trustno1', 'master', 'shadow', 'michael', 'jennifer', 'computer',
  'biftu', 'biftu123', 'pharmacy', 'pharmacy1', 'pharmacy123',
  'ethiopia', 'ethiopia1', 'addis', 'addisababa', 'jimma', 'jimma123',
  'secret', 'secret123', 'secret1234', 'changeme', 'changeme123',
  'temp1234', 'test1234', 'default', 'default123', 'user1234',
];

const COMMON = new Set(COMMON_PASSWORDS);

function normalize(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function isStraightSequence(text) {
  const value = String(text || '');
  if (value.length < 6) return false;
  let up = 1;
  let down = 1;
  for (let i = 1; i < value.length; i += 1) {
    const step = value.charCodeAt(i) - value.charCodeAt(i - 1);
    up = step === 1 ? up + 1 : 1;
    down = step === -1 ? down + 1 : 1;
    if (up >= 6 || down >= 6) return true;
  }
  return false;
}

function isRepeatedCharacter(text) {
  return /^(.)\1+$/.test(String(text || ''));
}

function nameParts(fullName) {
  return String(fullName || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((part) => part.length >= 4);
}

/*
 * A password problem, or null when the password is good.
 *
 * options.minLength        default 12 (staff)
 * options.requireComplexity default true: upper, lower, number and symbol
 * options.mixLettersDigits  false: customer minimum is a letter and a number
 * options.username, options.fullName: a password may not contain them
 */
function passwordProblem(password, options = {}) {
  const minLength = options.minLength || STAFF_MIN_LENGTH;
  const requireComplexity = options.requireComplexity !== false;
  const mixLettersDigits = options.mixLettersDigits === true;

  if (typeof password !== 'string' || password.length === 0) {
    return 'Password is required.';
  }
  if (Buffer.byteLength(password, 'utf8') > MAX_BYTES) {
    return 'Password must have at most 72 characters.';
  }
  if (password.length < minLength) {
    return `Password must have at least ${minLength} characters.`;
  }

  if (requireComplexity) {
    if (!/[a-z]/.test(password)) return 'Password must have a lowercase letter.';
    if (!/[A-Z]/.test(password)) return 'Password must have an uppercase letter.';
    if (!/[0-9]/.test(password)) return 'Password must have a number.';
    if (!/[^A-Za-z0-9]/.test(password)) return 'Password must have a symbol.';
  }

  if (mixLettersDigits) {
    if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      return 'Password must have at least one letter and one number.';
    }
  }

  const flat = normalize(password);
  if (COMMON.has(flat)) {
    return 'That password is easy to guess. Choose another one.';
  }
  if (isStraightSequence(flat)) {
    return 'That password is easy to guess. Choose another one.';
  }
  if (isRepeatedCharacter(flat)) {
    return 'That password is easy to guess. Choose another one.';
  }

  const username = normalize(options.username);
  if (username.length >= 3 && flat.includes(username)) {
    return 'Password must not contain the username.';
  }
  if (nameParts(options.fullName).some((part) => flat.includes(part))) {
    return 'Password must not contain your name.';
  }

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

module.exports = {
  COST,
  STAFF_MIN_LENGTH,
  CUSTOMER_MIN_LENGTH,
  MAX_BYTES,
  passwordProblem,
  hashPassword,
  verifyPassword,
  burnTime,
};
