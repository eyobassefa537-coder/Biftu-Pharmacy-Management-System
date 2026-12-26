/*
 * Medicine images.
 *
 * Two kinds of image, both served from this computer only:
 *   1. A real photo from frontend/images/medicines/, used only when the
 *      medicine name (or brand), the strength and the dosage form all agree.
 *   2. A generated label card for one medicine, written as a small SVG file.
 *
 * No image is downloaded at request time. A lookup cache keeps the answers, so
 * a list of hundreds of medicines does no repeated file work.
 */
const fs = require('fs');
const path = require('path');

const IMAGE_ROOT = path.join(__dirname, '..', '..', 'frontend', 'images', 'medicines');
const GENERATED_DIR = path.join(IMAGE_ROOT, 'generated');
const PUBLIC_PREFIX = '/images/medicines/';
const PHOTO_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];
const LOCAL_IMAGE = /^\/images\/medicines\/[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*\.(?:svg|jpg|jpeg|png|webp)$/i;

/* ---------- small helpers ---------- */

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function escapeXml(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function fileFor(url) {
  if (!url || !LOCAL_IMAGE.test(url)) return null;
  const name = url.slice(PUBLIC_PREFIX.length);
  const abs = path.resolve(IMAGE_ROOT, name);
  if (!abs.startsWith(path.resolve(IMAGE_ROOT) + path.sep)) return null;
  return abs;
}

function exists(url) {
  const abs = fileFor(url);
  return Boolean(abs && fs.existsSync(abs));
}

function isLocalImageUrl(url) {
  return typeof url === 'string' && LOCAL_IMAGE.test(url);
}

/* A label card drawn by this service, not a real photo. A real photo in the
   catalog always wins over an older label card. */
function isGeneratedImageUrl(url) {
  return typeof url === 'string' && url.startsWith(`${PUBLIC_PREFIX}generated/`);
}

/* ---------- photo catalog (read once, refreshed when the folder changes) ---------- */

let catalog = { stamp: 0, files: new Set() };

function photoFiles() {
  let stat;
  try {
    stat = fs.statSync(IMAGE_ROOT);
  } catch {
    return catalog.files;
  }
  if (catalog.stamp === stat.mtimeMs) return catalog.files;
  let names = [];
  try {
    names = fs.readdirSync(IMAGE_ROOT);
  } catch {
    names = [];
  }
  const files = new Set(
    names.filter((name) => PHOTO_EXTENSIONS.includes(path.extname(name).toLowerCase()))
  );
  catalog = { stamp: stat.mtimeMs, files };
  return files;
}

/* Lookup answers are kept per catalog stamp, so a new photo is seen at once. */
const lookupCache = new Map();

function strengthVariants(value) {
  const slug = slugify(value);
  if (!slug) return [];
  const compact = slug.replace(/-/g, '');
  return compact && compact !== slug ? [slug, compact] : [slug];
}

function formVariants(value) {
  const slug = slugify(value);
  if (!slug) return [];
  const singular = slug.replace(/([a-z])s$/, '$1');
  return singular !== slug ? [slug, singular] : [slug];
}

/*
 * Name (or brand) + strength + dosage form must all agree. A file named only
 * after the medicine is used only when the medicine has no strength and no
 * dosage form, so an uncertain match never picks a wrong product photo.
 */
function photoFor(med) {
  if (!med) return null;
  const keys = [];
  for (const value of [med.name, med.brand_name]) {
    const slug = slugify(value);
    if (slug && !keys.includes(slug)) keys.push(slug);
  }
  if (!keys.length) return null;

  const strengths = strengthVariants(med.strength);
  const forms = formVariants(med.dosage_form);
  const signature = `${catalog.stamp}|${keys.join('|')}|${strengths.join('|')}|${forms.join('|')}`;
  if (lookupCache.has(signature)) return lookupCache.get(signature);

  const files = photoFiles();
  const candidates = [];
  const add = (slug) => {
    if (slug && !candidates.includes(slug)) candidates.push(slug);
  };
  for (const key of keys) {
    if (strengths.length && forms.length) {
      for (const strength of strengths) {
        for (const form of forms) add(`${key}-${strength}-${form}`);
      }
    }
    if (strengths.length && !forms.length) {
      for (const strength of strengths) add(`${key}-${strength}`);
    }
    if (!strengths.length && !forms.length) add(key);
  }

  let found = null;
  for (const slug of candidates) {
    const match = [...files].find((file) => file.slice(0, -path.extname(file).length) === slug);
    if (match) {
      found = PUBLIC_PREFIX + match;
      break;
    }
  }
  lookupCache.set(signature, found);
  return found;
}

/* ---------- generated label card ---------- */

const FAMILIES = [
  { match: /tablet|caplet|chewable/, key: 'tablet', from: '#e0f2fe', to: '#bae6fd', accent: '#0369a1' },
  { match: /capsule/, key: 'capsule', from: '#fef3c7', to: '#fde68a', accent: '#b45309' },
  { match: /syrup|suspension|solution|elixir|drops|liquid|oral/, key: 'liquid', from: '#ccfbf1', to: '#99f6e4', accent: '#0f766e' },
  { match: /injection|vial|ampoule|infusion/, key: 'injection', from: '#ede9fe', to: '#ddd6fe', accent: '#6d28d9' },
  { match: /cream|ointment|gel|lotion|tube/, key: 'cream', from: '#ffe4e6', to: '#fecdd3', accent: '#be123c' },
  { match: /sachet|powder|granule/, key: 'sachet', from: '#ffedd5', to: '#fed7aa', accent: '#c2410c' },
  { match: /inhaler|spray|nebule/, key: 'inhaler', from: '#dbeafe', to: '#bfdbfe', accent: '#1d4ed8' },
];

function familyFor(med) {
  const text = `${med.dosage_form || ''} ${med.unit || ''} ${med.name || ''}`.toLowerCase();
  return FAMILIES.find((family) => family.match.test(text)) || {
    key: 'default',
    from: '#e2e8f0',
    to: '#cbd5e1',
    accent: '#334155',
  };
}

function iconFor(family) {
  switch (family.key) {
    case 'tablet':
      return '<circle cx="200" cy="150" r="42" fill="#ffffff" stroke="' + family.accent + '" stroke-width="5"/>' +
        '<path d="M170 150h60" stroke="' + family.accent + '" stroke-width="5" stroke-linecap="round"/>';
    case 'capsule':
      return '<g transform="rotate(-32 200 150)">' +
        '<rect x="152" y="126" width="96" height="48" rx="24" fill="#ffffff" stroke="' + family.accent + '" stroke-width="5"/>' +
        '<path d="M200 126v48" stroke="' + family.accent + '" stroke-width="4"/>' +
        '<path d="M152 150a24 24 0 0 1 24-24h24v48h-24a24 24 0 0 1-24-24z" fill="' + family.accent + '" opacity="0.35"/></g>';
    case 'liquid':
      return '<rect x="182" y="104" width="36" height="20" rx="5" fill="' + family.accent + '"/>' +
        '<path d="M176 124h48l10 26v54a10 10 0 0 1-10 10h-48a10 10 0 0 1-10-10v-54z" fill="#ffffff" stroke="' + family.accent + '" stroke-width="5"/>' +
        '<path d="M171 168h58" stroke="' + family.accent + '" stroke-width="4"/>';
    case 'injection':
      return '<g transform="rotate(34 200 150)">' +
        '<rect x="186" y="98" width="28" height="20" rx="4" fill="' + family.accent + '"/>' +
        '<rect x="180" y="116" width="40" height="76" rx="10" fill="#ffffff" stroke="' + family.accent + '" stroke-width="5"/>' +
        '<path d="M180 148h40" stroke="' + family.accent + '" stroke-width="4"/></g>';
    case 'cream':
      return '<g transform="rotate(18 200 150)">' +
        '<rect x="168" y="92" width="64" height="26" rx="6" fill="' + family.accent + '"/>' +
        '<path d="M174 118h52l-8 94a12 12 0 0 1-12 11h-12a12 12 0 0 1-12-11z" fill="#ffffff" stroke="' + family.accent + '" stroke-width="5"/></g>';
    case 'sachet':
      return '<path d="M150 108h100v84a12 12 0 0 1-12 12h-76a12 12 0 0 1-12-12z" fill="#ffffff" stroke="' + family.accent + '" stroke-width="5"/>' +
        '<path d="M150 108l12-16h76l12 16" fill="none" stroke="' + family.accent + '" stroke-width="5"/>' +
        '<path d="M166 156h68" stroke="' + family.accent + '" stroke-width="4" stroke-linecap="round"/>';
    case 'inhaler':
      return '<rect x="176" y="106" width="48" height="30" rx="8" fill="' + family.accent + '"/>' +
        '<path d="M186 136h28v56a14 14 0 0 1-14 14h0a14 14 0 0 1-14-14z" fill="#ffffff" stroke="' + family.accent + '" stroke-width="5"/>';
    default:
      return '<rect x="158" y="108" width="84" height="84" rx="18" fill="#ffffff" stroke="' + family.accent + '" stroke-width="5"/>' +
        '<path d="M200 130v44M178 152h44" stroke="' + family.accent + '" stroke-width="9" stroke-linecap="round"/>';
  }
}

function wrap(text, maxChars, maxLines) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length <= maxChars) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = word;
    if (lines.length === maxLines - 1) break;
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (lines.length === maxLines) {
    const joined = lines.join(' ');
    if (joined.length < String(text).length) {
      const last = lines[maxLines - 1];
      lines[maxLines - 1] = `${last.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
    }
  }
  return lines.length ? lines : ['Medicine'];
}

function cardFor(med) {
  const family = familyFor(med);
  const name = med.name || 'Medicine';
  const lines = wrap(name, 17, 3);
  const nameSize = lines.length === 1 ? 30 : lines.length === 2 ? 25 : 21;
  const nameStart = 262 - (lines.length - 1) * (nameSize + 6) * 0.5;

  const nameText = lines
    .map(
      (line, index) =>
        `<text x="200" y="${nameStart + index * (nameSize + 6)}" text-anchor="middle" ` +
        `font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="${nameSize}" ` +
        `font-weight="700" fill="#0f172a">${escapeXml(line)}</text>`
    )
    .join('');

  const form = (med.dosage_form || med.unit || '').toUpperCase();
  const strength = (med.strength || '').trim();
  const brand = (med.brand_name || med.generic_name || '').trim();
  const detail = [strength, brand].filter(Boolean).join('  ·  ');

  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400" role="img">' +
    `<title>${escapeXml(name + (strength ? ' ' + strength : ''))}</title>` +
    '<defs>' +
    `<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${family.from}"/><stop offset="1" stop-color="${family.to}"/></linearGradient>` +
    '<filter id="sh" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="6" stdDeviation="8" flood-color="#0f172a" flood-opacity="0.16"/></filter>' +
    '</defs>' +
    '<rect width="400" height="400" fill="url(#bg)"/>' +
    '<circle cx="338" cy="52" r="92" fill="#ffffff" opacity="0.22"/>' +
    '<circle cx="44" cy="356" r="76" fill="#ffffff" opacity="0.16"/>' +
    '<rect x="42" y="42" width="316" height="316" rx="28" fill="#ffffff" filter="url(#sh)"/>' +
    `<rect x="42" y="42" width="316" height="7" rx="3.5" fill="${family.accent}"/>` +
    `<text x="200" y="84" text-anchor="middle" font-family="Segoe UI, Arial, Helvetica, sans-serif" ` +
    `font-size="13" font-weight="700" letter-spacing="2.4" fill="${family.accent}">${escapeXml(form || 'MEDICINE')}</text>` +
    iconFor(family) +
    nameText +
    (detail
      ? `<text x="200" y="308" text-anchor="middle" font-family="Segoe UI, Arial, Helvetica, sans-serif" ` +
        `font-size="16" fill="#475569">${escapeXml(detail)}</text>`
      : '') +
    '<line x1="120" y1="326" x2="280" y2="326" stroke="#e2e8f0" stroke-width="1.5"/>' +
    '<text x="200" y="346" text-anchor="middle" font-family="Segoe UI, Arial, Helvetica, sans-serif" ' +
    'font-size="10" letter-spacing="2" fill="#94a3b8">BIFTU PHARMACY</text>' +
    '</svg>'
  );
}

/* id -> { signature, url }: a changed medicine redraws its card at once. */
const generatedCache = new Map();

function generatedFor(med) {
  const name = `${med.id}-${slugify(med.name) || 'medicine'}-${slugify(med.strength) || 'standard'}`.slice(0, 90);
  const fileName = `${name}.svg`;
  const url = `${PUBLIC_PREFIX}generated/${fileName}`;
  const signature = [med.id, med.name, med.strength, med.dosage_form, med.unit, med.brand_name, med.generic_name].join('|');

  const cached = generatedCache.get(med.id);
  if (cached && cached.signature === signature && cached.url === url && exists(url)) return url;

  try {
    fs.mkdirSync(GENERATED_DIR, { recursive: true });
    const target = path.join(GENERATED_DIR, fileName);
    const svg = cardFor(med);
    let current = null;
    try {
      current = fs.readFileSync(target, 'utf8');
    } catch {
      current = null;
    }
    if (current !== svg) fs.writeFileSync(target, svg, 'utf8');

    /* One image per medicine: remove cards from an older name or strength. */
    for (const file of fs.readdirSync(GENERATED_DIR)) {
      if (file !== fileName && file.startsWith(`${med.id}-`) && file.endsWith('.svg')) {
        try {
          fs.unlinkSync(path.join(GENERATED_DIR, file));
        } catch {
          /* A file that is open elsewhere can stay for now. */
        }
      }
    }
    generatedCache.set(med.id, { signature, url });
    return url;
  } catch (err) {
    console.error('Medicine image could not be written:', err.message);
    return '/images/medicine-placeholder.svg';
  }
}

/* ---------- public API ---------- */

/*
 * The image to show for one medicine. A stored local photo wins. A stored
 * label card stays only while no real photo matches. Any other stored value
 * is ignored (no remote and no unsafe address is used).
 */
function imageFor(med) {
  if (!med) return '/images/medicine-placeholder.svg';
  const stored = med.image_url;
  const usable = Boolean(stored && isLocalImageUrl(stored) && exists(stored));
  if (usable && !isGeneratedImageUrl(stored)) return stored;
  const photo = photoFor(med);
  if (photo) return photo;
  if (usable) return stored;
  return generatedFor(med);
}

/* The address to store in the database for this medicine. */
function storedImageFor(med) {
  return photoFor(med) || generatedFor(med);
}

module.exports = {
  imageFor,
  storedImageFor,
  isLocalImageUrl,
  isGeneratedImageUrl,
  clearCache() {
    lookupCache.clear();
    generatedCache.clear();
    catalog = { stamp: 0, files: new Set() };
  },
};
