/*
 * Bank transfer proof files.
 *
 * Only a real JPG, PNG or PDF file is accepted. The type comes from the file
 * bytes, never from the browser header or the file name alone. Files are
 * stored outside the public frontend folder, under random names, and are
 * served only through an authorised API route.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { ApiError } = require('../utils/errors');

const MAX_BYTES = 5 * 1024 * 1024;
const PROOF_DIR = path.resolve(
  process.env.PROOF_UPLOAD_DIR || path.join(__dirname, '..', 'uploads', 'proofs')
);
const ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.pdf'];
const STORED_NAME = /^[a-f0-9]{32}\.(?:jpg|png|webp|pdf)$/;

const TYPES = [
  { mime: 'image/jpeg', ext: 'jpg', matches: (buf) => buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff },
  {
    mime: 'image/png',
    ext: 'png',
    matches: (buf) => buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  {
    mime: 'image/webp',
    ext: 'webp',
    matches: (buf) => buf.slice(0, 4).equals(Buffer.from('RIFF')) && buf.slice(8, 12).equals(Buffer.from('WEBP')),
  },
  { mime: 'application/pdf', ext: 'pdf', matches: (buf) => buf.slice(0, 5).equals(Buffer.from('%PDF-')) },
];

function cleanName(value) {
  const base = path.basename(String(value || '').replace(/\\/g, '/'));
  return base.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 200);
}

/* Check the bytes and the file name. Return the safe facts to store. */
function verify(buffer, originalName) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new ApiError(400, 'Choose a receipt file to upload.', 'missing_file');
  }
  if (buffer.length > MAX_BYTES) {
    throw new ApiError(413, 'The proof file must be 5 MB or smaller.', 'file_too_large');
  }
  const name = cleanName(originalName);
  const ext = path.extname(name).toLowerCase();
  if (!name || !ALLOWED_EXTENSIONS.includes(ext)) {
    throw new ApiError(400, 'Upload a JPG, JPEG, PNG or PDF file.', 'invalid_file_type');
  }
  const type = TYPES.find((item) => item.matches(buffer));
  const extMatches = type && (ext === '.' + type.ext || (type.mime === 'image/jpeg' && ext === '.jpeg'));
  if (!type || !extMatches) {
    throw new ApiError(400, 'The file is not a valid JPG, PNG or PDF image.', 'invalid_file_type');
  }
  return { original_name: name, mime_type: type.mime, file_size: buffer.length, ext: type.ext };
}

async function save(buffer, originalName) {
  const facts = verify(buffer, originalName);
  const storedName = `${crypto.randomBytes(16).toString('hex')}.${facts.ext}`;
  await fs.promises.mkdir(PROOF_DIR, { recursive: true });
  await fs.promises.writeFile(path.join(PROOF_DIR, storedName), buffer, { flag: 'wx', mode: 0o600 });
  return {
    file_path: `proofs/${storedName}`,
    original_name: facts.original_name,
    mime_type: facts.mime_type,
    file_size: facts.file_size,
  };
}

/* Absolute path for a stored proof, or null when the value is not safe. */
function resolve(filePath) {
  const name = path.basename(String(filePath || ''));
  if (!STORED_NAME.test(name)) return null;
  const abs = path.join(PROOF_DIR, name);
  if (!abs.startsWith(PROOF_DIR + path.sep)) return null;
  return abs;
}

function existingFile(filePath) {
  const abs = resolve(filePath);
  if (!abs) return null;
  try {
    if (!fs.statSync(abs).isFile()) return null;
  } catch {
    return null;
  }
  return abs;
}

async function remove(filePath) {
  const abs = resolve(filePath);
  if (!abs) return;
  try {
    await fs.promises.unlink(abs);
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('Proof file could not be removed:', err.message);
  }
}

module.exports = { MAX_BYTES, PROOF_DIR, verify, save, resolve, existingFile, remove };
