/*
 * Encrypt small secrets at rest (the authenticator secret of each account).
 *
 * AES-256-GCM with a random IV. The record is base64(iv | tag | ciphertext).
 * The key comes from SECURITY_ENCRYPTION_KEY. When that value is not set,
 * the key is derived from SESSION_SECRET, so an existing installation keeps
 * working without a new file. Set SECURITY_ENCRYPTION_KEY in production and
 * keep a safe copy: without it the stored 2FA secrets cannot be read.
 */
const crypto = require('crypto');

let warned = false;

function baseValue() {
  const explicit = process.env.SECURITY_ENCRYPTION_KEY;
  if (explicit && explicit.length >= 32) return explicit;
  if (!warned && explicit) {
    warned = true;
    console.warn('SECURITY_ENCRYPTION_KEY is shorter than 32 characters. Use a longer random value.');
  }
  if (process.env.SESSION_SECRET) {
    if (!warned) {
      warned = true;
      console.warn(
        'SECURITY_ENCRYPTION_KEY is not set. 2FA secrets use a key derived from SESSION_SECRET. ' +
          'Set SECURITY_ENCRYPTION_KEY before production and keep a copy.'
      );
    }
    return process.env.SESSION_SECRET;
  }
  throw new Error('SECURITY_ENCRYPTION_KEY or SESSION_SECRET must be set.');
}

function key() {
  return crypto.createHash('sha256').update(`biftu-secret-box:${baseValue()}`).digest();
}

function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

function decrypt(payload) {
  if (!payload) return null;
  const raw = Buffer.from(String(payload), 'base64');
  if (raw.length < 29) return null;
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const body = raw.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
}

module.exports = { encrypt, decrypt };
