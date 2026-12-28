/*
 * Pharmacy settings: one row (id = 1).
 *
 * VAT is off until an administrator turns it on, and the rate stays 0 until
 * the owner supplies the real rate. Nothing here assumes a rate. The
 * pharmacy name, address, phone, email and TIN come from the owner; the code
 * never invents them.
 *
 * A sale keeps its own copy of the VAT rate and amount, so a later settings
 * change never changes an old receipt.
 */
const { pool } = require('../config/db');
const { withTransaction, audit } = require('../utils/query');
const { ApiError } = require('../utils/errors');

const DEFAULTS = {
  id: 1,
  name: 'Biftu Pharmacy',
  address: 'Jimma, Ethiopia',
  phone: null,
  email: null,
  tin: null,
  vat_number: null,
  vat_registered: 0,
  vat_rate: 0,
  logo_path: null,
  currency: 'ETB',
  expiry_alert_days: 90,
  receipt_header: null,
  receipt_footer: 'Thank you. Keep medicines out of reach of children.',
  bank_name: null,
  bank_account_name: null,
  bank_account_number: null,
  bank_branch: null,
  bank_transfer_instructions: null,
  delivery_enabled: 1,
  delivery_fee: 0,
  free_delivery_threshold: null,
  min_order_amount: 0,
};

function money(value) {
  return Number(Number(value || 0).toFixed(2));
}

function text(value, max) {
  if (value === undefined || value === null) return null;
  const out = String(value).trim();
  return out ? out.slice(0, max) : null;
}

function present(row) {
  const base = { ...DEFAULTS, ...(row || {}) };
  return {
    ...base,
    vat_registered: Boolean(Number(base.vat_registered)),
    vat_rate: money(base.vat_rate),
    expiry_alert_days: Number(base.expiry_alert_days),
    currency: base.currency || 'ETB',
    delivery_enabled: Boolean(Number(base.delivery_enabled)),
    delivery_fee: money(base.delivery_fee),
    free_delivery_threshold:
      base.free_delivery_threshold === null || base.free_delivery_threshold === undefined
        ? null
        : money(base.free_delivery_threshold),
    min_order_amount: money(base.min_order_amount),
  };
}

async function get() {
  const [rows] = await pool.query('SELECT * FROM pharmacy_settings WHERE id = 1');
  return present(rows[0]);
}

/* The receipt and POS need these facts. They are not secret to staff. */
async function receiptSettings() {
  const settings = await get();
  return {
    name: settings.name,
    address: settings.address,
    phone: settings.phone,
    email: settings.email,
    tin: settings.tin,
    vat_number: settings.vat_number,
    currency: settings.currency,
    vat_registered: settings.vat_registered,
    vat_rate: settings.vat_rate,
    logo_path: settings.logo_path,
    receipt_header: settings.receipt_header,
    receipt_footer: settings.receipt_footer,
  };
}

/* Bank account facts for customers who pay by bank transfer.
   These stay null/empty until the owner enters real details. */
async function bankDetails() {
  const settings = await get();
  return {
    bank_name: settings.bank_name,
    bank_account_name: settings.bank_account_name,
    bank_account_number: settings.bank_account_number,
    bank_branch: settings.bank_branch,
    bank_transfer_instructions: settings.bank_transfer_instructions,
    configured: Boolean(settings.bank_name && settings.bank_account_number),
  };
}

/* Delivery facts for customer checkout. Read from the settings row only. */
async function deliverySettings() {
  const settings = await get();
  return {
    enabled: settings.delivery_enabled,
    fee: settings.delivery_fee,
    free_above: settings.free_delivery_threshold,
    min_order_amount: settings.min_order_amount,
  };
}

/*
 * The one place that decides the delivery fee for an order.
 * The customer never sends a fee; the server always runs this function.
 */
function calculateDeliveryFee(delivery, subtotal) {
  const amount = money(subtotal);
  if (!delivery || !delivery.enabled) return 0;
  const freeAbove = delivery.free_above === null || delivery.free_above === undefined ? null : money(delivery.free_above);
  if (freeAbove !== null && freeAbove > 0 && amount >= freeAbove) return 0;
  return money(delivery.fee);
}

/* TIN: digits only, 9 to 15 of them. The real number comes from the owner. */
function cleanTin(value) {
  const tin = text(value, 40);
  if (!tin) return null;
  const digits = tin.replace(/[\s-]/g, '');
  if (!/^\d{9,15}$/.test(digits)) {
    throw new ApiError(400, 'The TIN must have 9 to 15 digits.', 'invalid_tin');
  }
  return digits;
}

function cleanEmail(value) {
  const email = text(value, 120);
  if (!email) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ApiError(400, 'The email address is not valid.', 'invalid_email');
  }
  return email;
}

/* Logo: a local file path in this project, or a small image data URL saved in
   the settings row. Remote URLs are refused so the image policy stays
   "self" plus data images. */
function cleanLogo(value) {
  if (value === undefined) return undefined;
  const logo = value === null ? '' : String(value).trim();
  if (!logo) return null;
  if (logo.length > 2000000) {
    throw new ApiError(400, 'The logo image must be 1.5 MB or smaller.', 'invalid_logo');
  }
  if (/^\/images\/[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*\.(?:svg|jpg|jpeg|png|webp)$/i.test(logo)) return logo;
  if (/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(logo)) return logo;
  throw new ApiError(400, 'The logo must be a PNG, JPEG or WebP image.', 'invalid_logo');
}

/* Load the saved settings row at startup. The row is created by migration
   003; this confirms it can be read before the server accepts requests. */
async function loadStartupSettings() {
  const settings = await get();
  return settings;
}

async function update(input, user, ip) {
  const current = await get();

  const name = text(input.name, 150) || current.name;
  if (name.length < 2) throw new ApiError(400, 'The pharmacy name is too short.', 'bad_request');

  const vatRegistered =
    input.vat_registered === undefined
      ? current.vat_registered
      : input.vat_registered === true || input.vat_registered === 1 || input.vat_registered === '1' || input.vat_registered === 'true';
  let vatRate = input.vat_rate === undefined || input.vat_rate === '' ? current.vat_rate : Number(input.vat_rate);
  if (!Number.isFinite(vatRate) || vatRate < 0 || vatRate > 100) {
    throw new ApiError(400, 'The VAT rate must be between 0 and 100.', 'invalid_vat_rate');
  }
  vatRate = money(vatRate);
  if (vatRegistered && vatRate <= 0) {
    throw new ApiError(400, 'Set the VAT rate that the owner confirmed before you turn VAT on.', 'missing_vat_rate');
  }

  const alertDays = input.expiry_alert_days === undefined || input.expiry_alert_days === ''
    ? current.expiry_alert_days
    : Math.trunc(Number(input.expiry_alert_days));
  if (!Number.isFinite(alertDays) || alertDays < 1 || alertDays > 3650) {
    throw new ApiError(400, 'The expiry warning must be 1 to 3650 days.', 'invalid_expiry_days');
  }

  const bool = (value) => value === true || value === 1 || value === '1' || value === 'true';
  const deliveryEnabled =
    input.delivery_enabled === undefined ? current.delivery_enabled : bool(input.delivery_enabled);
  const deliveryFee =
    input.delivery_fee === undefined || input.delivery_fee === ''
      ? current.delivery_fee
      : Number(input.delivery_fee);
  if (!Number.isFinite(deliveryFee) || deliveryFee < 0 || deliveryFee > 1000000) {
    throw new ApiError(400, 'The delivery fee must be between 0 and 1,000,000 ETB.', 'invalid_delivery_fee');
  }
  let freeAbove = current.free_delivery_threshold;
  if (input.free_delivery_threshold !== undefined) {
    if (input.free_delivery_threshold === '' || input.free_delivery_threshold === null) {
      freeAbove = null;
    } else {
      freeAbove = Number(input.free_delivery_threshold);
      if (!Number.isFinite(freeAbove) || freeAbove < 0 || freeAbove > 100000000) {
        throw new ApiError(400, 'The free delivery amount must be 0 or more.', 'invalid_free_delivery');
      }
      freeAbove = freeAbove > 0 ? money(freeAbove) : null;
    }
  }
  const minOrder =
    input.min_order_amount === undefined || input.min_order_amount === ''
      ? current.min_order_amount
      : Number(input.min_order_amount);
  if (!Number.isFinite(minOrder) || minOrder < 0 || minOrder > 100000000) {
    throw new ApiError(400, 'The minimum order amount must be 0 or more.', 'invalid_min_order');
  }

  const keepText = (value, currentValue, max) =>
    value === undefined ? currentValue : text(value, max);
  const logoPath = cleanLogo(input.logo_path);

  const values = {
    name,
    address: input.address === undefined ? current.address : text(input.address, 255) || current.address,
    phone: keepText(input.phone, current.phone, 40),
    email: input.email === undefined ? current.email : cleanEmail(input.email),
    tin: input.tin === undefined ? current.tin : cleanTin(input.tin),
    vat_number: keepText(input.vat_number, current.vat_number, 40),
    vat_registered: vatRegistered ? 1 : 0,
    vat_rate: vatRate,
    expiry_alert_days: alertDays,
    logo_path: logoPath === undefined ? current.logo_path : logoPath,
    receipt_header: keepText(input.receipt_header, current.receipt_header, 255),
    receipt_footer: keepText(input.receipt_footer, current.receipt_footer, 255),
    bank_name: input.bank_name === undefined ? current.bank_name : text(input.bank_name, 120),
    bank_account_name:
      input.bank_account_name === undefined ? current.bank_account_name : text(input.bank_account_name, 150),
    bank_account_number:
      input.bank_account_number === undefined ? current.bank_account_number : text(input.bank_account_number, 60),
    bank_branch: input.bank_branch === undefined ? current.bank_branch : text(input.bank_branch, 120),
    bank_transfer_instructions:
      input.bank_transfer_instructions === undefined
        ? current.bank_transfer_instructions
        : text(input.bank_transfer_instructions, 500),
    delivery_enabled: deliveryEnabled ? 1 : 0,
    delivery_fee: money(deliveryFee),
    free_delivery_threshold: freeAbove,
    min_order_amount: money(minOrder),
    updated_by: user ? user.id : null,
  };

  await withTransaction(async (conn) => {
    await conn.query(
      `UPDATE pharmacy_settings
       SET name = ?, address = ?, phone = ?, email = ?, tin = ?, vat_number = ?,
           vat_registered = ?, vat_rate = ?, expiry_alert_days = ?,
           logo_path = ?, receipt_header = ?, receipt_footer = ?,
           bank_name = ?, bank_account_name = ?, bank_account_number = ?, bank_branch = ?,
           bank_transfer_instructions = ?,
           delivery_enabled = ?, delivery_fee = ?, free_delivery_threshold = ?, min_order_amount = ?,
           updated_by = ?
       WHERE id = 1`,
      [
        values.name,
        values.address,
        values.phone,
        values.email,
        values.tin,
        values.vat_number,
        values.vat_registered,
        values.vat_rate,
        values.expiry_alert_days,
        values.logo_path,
        values.receipt_header,
        values.receipt_footer,
        values.bank_name,
        values.bank_account_name,
        values.bank_account_number,
        values.bank_branch,
        values.bank_transfer_instructions,
        values.delivery_enabled,
        values.delivery_fee,
        values.free_delivery_threshold,
        values.min_order_amount,
        values.updated_by,
      ]
    );

    await audit(conn, {
      userId: user ? user.id : null,
      action: 'settings.update',
      entity: 'pharmacy_settings',
      entityId: 1,
      oldValues: {
        name: current.name,
        address: current.address,
        phone: current.phone,
        email: current.email,
        tin: current.tin,
        vat_number: current.vat_number,
        vat_registered: current.vat_registered,
        logo_path: current.logo_path,
        vat_rate: current.vat_rate,
        expiry_alert_days: current.expiry_alert_days,
        delivery_enabled: current.delivery_enabled,
        delivery_fee: current.delivery_fee,
        free_delivery_threshold: current.free_delivery_threshold,
        min_order_amount: current.min_order_amount,
      },
      newValues: values,
      ip,
    });
  });

  return get();
}

module.exports = {
  get,
  receiptSettings,
  bankDetails,
  deliverySettings,
  calculateDeliveryFee,
  update,
  loadStartupSettings,
  DEFAULTS,
};
