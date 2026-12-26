/*
 * Medicine catalog.
 * Stock is not a column of medicines: it is the sum of the active batches.
 */
const crypto = require('crypto');
const { pool } = require('../config/db');
const medicineImage = require('./medicineImageService');
const { pageParams, clampPager, likeTerm, pageResult, withTransaction, audit } = require('../utils/query');
const { ApiError } = require('../utils/errors');

/* Sort on the column names of the list query. The list is read through a
   wrapper, so these names are the aliases of the inner query. */
const SORTS = {
  name: 'name ASC',
  code: 'code ASC',
  newest: 'created_at DESC',
  stock: 'stock_quantity ASC',
  price: 'selling_price ASC',
};

/* Stock filters run on the same rows as the page. */
const STOCK_FILTERS = {
  low: 'stock_quantity > 0 AND stock_quantity <= min_stock_level',
  out: 'stock_quantity = 0',
  expired: 'expired_quantity > 0',
};

const LIST_SELECT = `
  SELECT m.id, m.code, m.name, m.generic_name, m.brand_name,
         m.image_url,
         m.dosage_form, m.strength, m.unit, m.barcode, m.description,
         m.prescription_type, m.requires_prescription,
         m.selling_price, m.purchase_cost, m.min_stock_level,
         m.storage_instructions, m.is_active, m.created_at, m.updated_at,
         m.category_id, c.name AS category_name,
         m.manufacturer_id, mf.name AS manufacturer_name,
         COALESCE(st.stock_quantity, 0) AS stock_quantity,
         st.next_expiry,
         st.expired_quantity
  FROM medicines m
  LEFT JOIN categories c ON c.id = m.category_id
  LEFT JOIN manufacturers mf ON mf.id = m.manufacturer_id
  LEFT JOIN (
    SELECT medicine_id,
           SUM(CASE WHEN status = 'active' AND expiry_date >= CURDATE()
                    THEN quantity_available ELSE 0 END) AS stock_quantity,
           SUM(CASE WHEN status = 'active' AND expiry_date < CURDATE()
                    THEN quantity_available ELSE 0 END) AS expired_quantity,
           MIN(CASE WHEN status = 'active' AND quantity_available > 0
                    AND expiry_date >= CURDATE() THEN expiry_date END) AS next_expiry
    FROM medicine_batches
    GROUP BY medicine_id
  ) st ON st.medicine_id = m.id
`;

function stockStatus(quantity, minLevel) {
  const qty = Number(quantity) || 0;
  const min = Number(minLevel) || 0;
  if (qty <= 0) return 'out_of_stock';
  if (qty <= min) return 'low_stock';
  return 'in_stock';
}

function decorate(row) {
  return {
    ...row,
    image_url: medicineImage.imageFor(row),
    stock_quantity: Number(row.stock_quantity) || 0,
    expired_quantity: Number(row.expired_quantity) || 0,
    stock_status: stockStatus(row.stock_quantity, row.min_stock_level),
    is_active: Boolean(row.is_active),
    requires_prescription: Boolean(row.requires_prescription),
  };
}

async function list(query = {}) {
  const pager = pageParams(query, 20, 100);
  const where = [];
  const params = [];

  const term = likeTerm(query.q);
  if (term) {
    where.push(
      '(m.name LIKE ? OR m.generic_name LIKE ? OR m.brand_name LIKE ? OR m.code LIKE ? OR m.barcode LIKE ?)'
    );
    params.push(term, term, term, term, term);
  }
  if (query.brand && String(query.brand).trim()) {
    where.push('(m.brand_name LIKE ? OR m.name LIKE ?)');
    const brand = likeTerm(query.brand);
    params.push(brand, brand);
  }
  if (query.category) {
    where.push('(m.category_id = ? OR c.name = ?)');
    params.push(query.category, query.category);
  }
  if (query.code) {
    where.push('m.code LIKE ?');
    params.push(likeTerm(query.code));
  }
  if (query.active === '0' || query.active === 'false') where.push('m.is_active = 0');
  else if (query.active === '1' || query.active === 'true') where.push('m.is_active = 1');

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = SORTS[query.sort] || SORTS.name;

  const filterSql = STOCK_FILTERS[query.stock] ? `WHERE ${STOCK_FILTERS[query.stock]}` : '';
  const inner = `${LIST_SELECT} ${whereSql}`;

  /* The count reads the same rows as the page, so a stock filter can never
     show a total that does not match the list. */
  const [countRows] = await pool.query(
    `SELECT COUNT(*) AS total FROM (${inner}) t ${filterSql}`,
    params
  );

  const page = clampPager(pager, countRows[0].total);

  const [rows] = await pool.query(
    `SELECT * FROM (${inner}) t ${filterSql} ORDER BY ${order} LIMIT ? OFFSET ?`,
    [...params, page.limit, page.offset]
  );

  return pageResult(rows.map(decorate), countRows[0].total, page);
}

async function getById(id) {
  const [rows] = await pool.query(`${LIST_SELECT} WHERE m.id = ?`, [id]);
  if (rows.length === 0) throw new ApiError(404, 'Medicine not found.', 'not_found');

  const [batches] = await pool.query(
    `SELECT b.id, b.batch_number, b.manufacture_date, b.expiry_date,
            b.quantity_received, b.quantity_available, b.purchase_price,
            b.selling_price, b.status, b.received_at,
            DATEDIFF(b.expiry_date, CURDATE()) AS days_to_expiry,
            s.name AS supplier_name
     FROM medicine_batches b
     LEFT JOIN suppliers s ON s.id = b.supplier_id
     WHERE b.medicine_id = ?
     ORDER BY b.expiry_date ASC, b.id ASC`,
    [id]
  );

  return { ...decorate(rows[0]), batches };
}

function cleanText(value, max) {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  if (!text) return null;
  return text.slice(0, max);
}

function numberOr(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

async function ensureReference(conn, table, id, label) {
  if (id === null || id === undefined || id === '') return;
  const [rows] = await conn.query(`SELECT id FROM ${table} WHERE id = ?`, [id]);
  if (rows.length === 0) {
    throw new ApiError(400, `The ${label} does not exist.`, 'bad_request');
  }
}

async function create(input, user, ip) {
  const id = await withTransaction(async (conn) => {
    const code = cleanText(input.code, 40);
    await ensureReference(conn, 'categories', input.category_id, 'category');
    await ensureReference(conn, 'manufacturers', input.manufacturer_id, 'manufacturer');
    const name = cleanText(input.name, 150);
    if (!name) throw new ApiError(400, 'The medicine name is required.', 'bad_request');

    /* A medicine without a code gets a temporary unique value. Two new
       medicines in one second must not collide on the unique code key. */
    const tempCode = code || `TMP-${crypto.randomUUID().slice(0, 16)}`;

    const [result] = await conn.query(
      `INSERT INTO medicines
        (code, name, generic_name, brand_name, category_id, manufacturer_id,
         dosage_form, strength, unit, barcode, description, image_url, prescription_type,
         selling_price, purchase_cost, min_stock_level, storage_instructions,
         requires_prescription, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        tempCode,
        name,
        cleanText(input.generic_name, 150),
        cleanText(input.brand_name, 150),
        input.category_id || null,
        input.manufacturer_id || null,
        cleanText(input.dosage_form, 40),
        cleanText(input.strength, 40),
        cleanText(input.unit, 30) || 'Tablet',
        cleanText(input.barcode, 60),
        cleanText(input.description, 500),
        cleanText(input.image_url, 500),
        ['otc', 'prescription', 'controlled'].includes(input.prescription_type)
          ? input.prescription_type
          : 'otc',
        numberOr(input.selling_price),
        numberOr(input.purchase_cost),
        Math.max(0, Math.trunc(numberOr(input.min_stock_level, 10))),
        cleanText(input.storage_instructions, 255),
        input.requires_prescription ? 1 : 0,
        input.is_active === false ? 0 : 1,
      ]
    );

    /* A stable code from the row id when the user did not give one. */
    const finalCode = code || `MED-${String(result.insertId).padStart(5, '0')}`;
    if (!code) {
      await conn.query('UPDATE medicines SET code = ? WHERE id = ?', [finalCode, result.insertId]);
    }

    /* Optional opening stock: one batch, so the medicine can be sold at once. */
    const openingQty = Math.trunc(numberOr(input.opening_quantity, 0));
    if (openingQty > 0) {
      if (!input.expiry_date) {
        throw new ApiError(400, 'Give the expiry date for the opening stock.', 'bad_request');
      }
      const [batch] = await conn.query(
        `INSERT INTO medicine_batches
          (medicine_id, batch_number, manufacture_date, expiry_date, quantity_received,
           quantity_available, purchase_price, selling_price, status, received_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', NOW())`,
        [
          result.insertId,
          cleanText(input.batch_number, 60) || `OPEN-${result.insertId}`,
          input.manufacture_date || null,
          input.expiry_date,
          openingQty,
          openingQty,
          numberOr(input.purchase_cost),
          numberOr(input.selling_price),
        ]
      );
      await conn.query(
        `INSERT INTO stock_movements
          (medicine_id, batch_id, type, quantity_change, quantity_before, quantity_after,
           reason, reference_type, reference_id, user_id)
         VALUES (?, ?, 'purchase', ?, 0, ?, 'Opening stock', 'opening', ?, ?)`,
        [result.insertId, batch.insertId, openingQty, openingQty, result.insertId, user.id]
      );
    }

    await audit(conn, {
      userId: user.id,
      action: 'medicine.create',
      entity: 'medicines',
      entityId: result.insertId,
      newValues: { code: finalCode, name },
      ip,
    });

    return result.insertId;
  });

  /* New medicines get their picture at once: a real photo when one matches,
     otherwise a label card for this medicine. */
  const saved = await getById(id);
  const given = cleanText(input.image_url, 500);
  const image = given || medicineImage.storedImageFor(saved);
  if (image && image !== saved.image_url) {
    await pool.query('UPDATE medicines SET image_url = ? WHERE id = ?', [image, id]);
    saved.image_url = image;
  }

  return saved;
}

async function update(id, input, user, ip) {
  const before = await getById(id);

  await ensureReference(pool, 'categories', input.category_id, 'category');
  await ensureReference(pool, 'manufacturers', input.manufacturer_id, 'manufacturer');

  const name = cleanText(input.name, 150);
  if (!name) throw new ApiError(400, 'The medicine name is required.', 'bad_request');

  await pool.query(
    `UPDATE medicines SET
       name = ?, generic_name = ?, brand_name = ?, category_id = ?, manufacturer_id = ?,
       dosage_form = ?, strength = ?, unit = ?, barcode = ?, description = ?, image_url = ?,
       prescription_type = ?, selling_price = ?, purchase_cost = ?, min_stock_level = ?,
       storage_instructions = ?, requires_prescription = ?, is_active = ?
     WHERE id = ?`,
    [
      name,
      cleanText(input.generic_name, 150),
      cleanText(input.brand_name, 150),
      input.category_id || null,
      input.manufacturer_id || null,
      cleanText(input.dosage_form, 40),
      cleanText(input.strength, 40),
      cleanText(input.unit, 30) || 'Tablet',
      cleanText(input.barcode, 60),
      cleanText(input.description, 500),
      cleanText(input.image_url, 500),
      ['otc', 'prescription', 'controlled'].includes(input.prescription_type)
        ? input.prescription_type
        : 'otc',
      numberOr(input.selling_price),
      numberOr(input.purchase_cost),
      Math.max(0, Math.trunc(numberOr(input.min_stock_level, 10))),
      cleanText(input.storage_instructions, 255),
      input.requires_prescription ? 1 : 0,
      input.is_active === false ? 0 : 1,
      id,
    ]
  );

  let after = await getById(id);

  /* A changed name, strength or form changes the picture. A custom image
     stays when the user gave one in this request. */
  const given = cleanText(input.image_url, 500);
  const image = given || medicineImage.storedImageFor(after);
  if (image && image !== after.image_url) {
    await pool.query('UPDATE medicines SET image_url = ? WHERE id = ?', [image, id]);
    after = await getById(id);
  }

  await withTransaction((conn) =>
    audit(conn, {
      userId: user.id,
      action: 'medicine.update',
      entity: 'medicines',
      entityId: id,
      oldValues: {
        name: before.name,
        selling_price: before.selling_price,
        purchase_cost: before.purchase_cost,
        min_stock_level: before.min_stock_level,
        is_active: before.is_active,
      },
      newValues: {
        name: after.name,
        selling_price: after.selling_price,
        purchase_cost: after.purchase_cost,
        min_stock_level: after.min_stock_level,
        is_active: after.is_active,
      },
      ip,
    })
  );

  return after;
}

async function setActive(id, active, user, ip) {
  const [result] = await pool.query('UPDATE medicines SET is_active = ? WHERE id = ?', [
    active ? 1 : 0,
    id,
  ]);
  if (result.affectedRows === 0) throw new ApiError(404, 'Medicine not found.', 'not_found');

  await withTransaction((conn) =>
    audit(conn, {
      userId: user.id,
      action: active ? 'medicine.enable' : 'medicine.disable',
      entity: 'medicines',
      entityId: id,
      newValues: { is_active: active },
      ip,
    })
  );

  return getById(id);
}

async function categories() {
  const [rows] = await pool.query(
    `SELECT c.id, c.name, c.description, c.is_active,
            (SELECT COUNT(*) FROM medicines m WHERE m.category_id = c.id) AS medicine_count
     FROM categories c ORDER BY c.name ASC`
  );
  return rows;
}

async function saveCategory(input, user, ip) {
  const name = cleanText(input.name, 80);
  if (!name) throw new ApiError(400, 'The category name is required.', 'bad_request');

  let id = input.id || null;
  if (id) {
    const [result] = await pool.query('UPDATE categories SET name = ?, description = ?, is_active = ? WHERE id = ?', [
      name,
      cleanText(input.description, 255),
      input.is_active === false ? 0 : 1,
      id,
    ]);
    if (result.affectedRows === 0) throw new ApiError(404, 'Category not found.', 'not_found');
  } else {
    const [result] = await pool.query('INSERT INTO categories (name, description) VALUES (?, ?)', [
      name,
      cleanText(input.description, 255),
    ]);
    id = result.insertId;
  }

  await withTransaction((conn) =>
    audit(conn, {
      userId: user.id,
      action: 'category.save',
      entity: 'categories',
      entityId: id,
      newValues: { name },
      ip,
    })
  );
  return { id, name };
}

async function manufacturers() {
  const [rows] = await pool.query(
    `SELECT mf.id, mf.name, mf.country, mf.is_active,
            (SELECT COUNT(*) FROM medicines m WHERE m.manufacturer_id = mf.id) AS medicine_count
     FROM manufacturers mf ORDER BY mf.name ASC`
  );
  return rows;
}

async function saveManufacturer(input, user, ip) {
  const name = cleanText(input.name, 150);
  if (!name) throw new ApiError(400, 'The manufacturer name is required.', 'bad_request');

  let id = input.id || null;
  if (id) {
    const [result] = await pool.query('UPDATE manufacturers SET name = ?, country = ?, is_active = ? WHERE id = ?', [
      name,
      cleanText(input.country, 80),
      input.is_active === false ? 0 : 1,
      id,
    ]);
    if (result.affectedRows === 0) throw new ApiError(404, 'Manufacturer not found.', 'not_found');
  } else {
    const [result] = await pool.query('INSERT INTO manufacturers (name, country) VALUES (?, ?)', [
      name,
      cleanText(input.country, 80),
    ]);
    id = result.insertId;
  }

  await withTransaction((conn) =>
    audit(conn, {
      userId: user.id,
      action: 'manufacturer.save',
      entity: 'manufacturers',
      entityId: id,
      newValues: { name },
      ip,
    })
  );
  return { id, name };
}

/*
 * Give every medicine its image. Each row keeps a custom local photo; every
 * other row gets the correct photo or its own generated label card. An older
 * label card is replaced as soon as a matching real photo exists.
 */
async function organizeImages(user, ip) {
  const [rows] = await pool.query(
    'SELECT id, name, generic_name, brand_name, strength, dosage_form, unit, image_url FROM medicines'
  );
  let updated = 0;
  for (const row of rows) {
    let image = row.image_url;
    if (
      !image ||
      !medicineImage.isLocalImageUrl(image) ||
      medicineImage.isGeneratedImageUrl(image)
    ) {
      image = medicineImage.storedImageFor(row);
    }
    if (image && image !== row.image_url) {
      await pool.query('UPDATE medicines SET image_url = ? WHERE id = ?', [image, row.id]);
      updated += 1;
    }
  }

  await withTransaction((conn) =>
    audit(conn, {
      userId: user.id,
      action: 'medicine.images.organize',
      entity: 'medicines',
      newValues: { updated, total: rows.length },
      ip,
    })
  );

  return { updated, total: rows.length, with_image: rows.length };
}

module.exports = {
  list,
  getById,
  create,
  update,
  setActive,
  categories,
  saveCategory,
  manufacturers,
  saveManufacturer,
  stockStatus,
  organizeImages,
};
