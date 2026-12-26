/*
 * Medicine sales analytics.
 *
 * Every number here comes from sales, sale_items, refunds and returns.
 * Nothing is made up. Rules used in every figure:
 *
 *  - A cancelled sale is never counted.
 *  - Revenue is net of refunds. A refund is spread over the lines of its
 *    sale in proportion to the line value, so one medicine is not charged
 *    for another medicine's refund.
 *  - VAT is inside the selling price (the retail rule). The VAT part is
 *    taken out of the revenue with the rate that the sale itself stored,
 *    so an old receipt keeps its rate. VAT is never part of profit.
 *  - Profit = net revenue - VAT - cost of goods sold. Cost of goods sold
 *    goes down again when a returned item went back into stock.
 *  - The business date is the MySQL server date (DATE(created_at)), the
 *    same rule the rest of the system uses.
 */
const { pool } = require('../config/db');
const { likeTerm } = require('../utils/query');
const { ApiError } = require('../utils/errors');
const imageService = require('./medicineImageService');

function money(value) {
  return Number(Number(value || 0).toFixed(2));
}

function num(value) {
  return Number(value || 0);
}

function iso(date) {
  const d = new Date(date.getTime());
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

function parseDay(text) {
  if (!text || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(`${text}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function resolveRange(query = {}) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const askedFrom = parseDay(query.from);
  const askedTo = parseDay(query.to);

  let from;
  let to = askedTo || today;
  const period = query.period || (askedFrom || askedTo ? 'custom' : 'month');

  if (askedFrom) {
    from = askedFrom;
  } else if (period === 'today') {
    from = today;
  } else if (period === 'week') {
    from = new Date(today);
    const weekday = (from.getDay() + 6) % 7; /* Monday is day 0 */
    from.setDate(from.getDate() - weekday);
  } else if (period === 'year') {
    from = new Date(today.getFullYear(), 0, 1);
  } else {
    from = new Date(today.getFullYear(), today.getMonth(), 1);
  }
  if (from > to) {
    const swap = from;
    from = to;
    to = swap;
  }

  const days = Math.floor((to - from) / 86400000) + 1;
  const previousTo = new Date(from);
  previousTo.setDate(previousTo.getDate() - 1);
  const previousFrom = new Date(previousTo);
  previousFrom.setDate(previousFrom.getDate() - (days - 1));

  const group = ['day', 'week', 'month', 'year'].includes(query.group)
    ? query.group
    : days <= 31
      ? 'day'
      : days <= 120
        ? 'week'
        : days <= 730
          ? 'month'
          : 'year';

  return {
    period,
    from: iso(from),
    to: iso(to),
    previous_from: iso(previousFrom),
    previous_to: iso(previousTo),
    days,
    group,
  };
}

function groupExpression(group) {
  if (group === 'week') {
    return {
      key: 'YEARWEEK(s.created_at, 1)',
      label: "CONCAT(YEARWEEK(s.created_at, 1), ' · ', MIN(DATE(s.created_at)), ' to ', MAX(DATE(s.created_at)))",
    };
  }
  if (group === 'month') {
    return { key: "DATE_FORMAT(s.created_at, '%Y-%m')", label: "DATE_FORMAT(s.created_at, '%Y-%m')" };
  }
  if (group === 'year') {
    return { key: 'YEAR(s.created_at)', label: 'YEAR(s.created_at)' };
  }
  return { key: 'DATE(s.created_at)', label: 'DATE(s.created_at)' };
}

/* The WHERE clause shared by every medicine query. */
function filters(query, range) {
  const where = ["s.status <> 'cancelled'", 'DATE(s.created_at) BETWEEN ? AND ?'];
  const params = [range.from, range.to];

  if (query.category_id) {
    where.push('m.category_id = ?');
    params.push(Number(query.category_id));
  }
  if (query.staff_id) {
    where.push('s.staff_id = ?');
    params.push(Number(query.staff_id));
  }
  if (query.medicine_id) {
    where.push('si.medicine_id = ?');
    params.push(Number(query.medicine_id));
  }
  if (query.payment_method) {
    where.push('EXISTS (SELECT 1 FROM payments pm WHERE pm.sale_id = s.id AND pm.method = ?)');
    params.push(String(query.payment_method));
  }
  const term = likeTerm(query.q);
  if (term) {
    where.push('(si.medicine_name LIKE ? OR m.name LIKE ? OR m.generic_name LIKE ? OR m.brand_name LIKE ? OR m.code LIKE ?)');
    params.push(term, term, term, term, term);
  }
  return { sql: where.join(' AND '), params };
}

const REFUND_JOIN = `LEFT JOIN (
    SELECT sale_id, SUM(amount) AS amount FROM refunds GROUP BY sale_id
  ) rf ON rf.sale_id = s.id`;

/*
 * One row per medicine. `gross` is the money taken for the lines, `refund`
 * the part of that money given back, so `net` is the money kept.
 */
async function medicineRows(query, range) {
  const f = filters(query, range);
  const [rows] = await pool.query(
    `SELECT COALESCE(si.medicine_id, 0) AS id,
            MAX(si.medicine_name) AS name,
            MAX(m.code) AS code,
            MAX(m.generic_name) AS generic_name,
            MAX(m.brand_name) AS brand_name,
            MAX(m.strength) AS strength,
            MAX(m.dosage_form) AS dosage_form,
            MAX(m.category_id) AS category_id,
            MAX(c.name) AS category,
            MAX(m.image_url) AS image_url,
            MAX(m.min_stock_level) AS min_stock_level,
            SUM(si.quantity) AS quantity,
            COUNT(DISTINCT s.id) AS transactions,
            COALESCE(SUM(si.subtotal), 0) AS gross,
            COALESCE(SUM(si.subtotal * COALESCE(rf.amount, 0) / NULLIF(s.total, 0)), 0) AS refund,
            COALESCE(SUM(si.subtotal * (s.vat_rate / (100 + s.vat_rate))), 0) AS vat_included,
            COALESCE(SUM(si.cost_price * si.quantity), 0) AS cost_goods
     FROM sale_items si
     JOIN sales s ON s.id = si.sale_id
     LEFT JOIN medicines m ON m.id = si.medicine_id
     LEFT JOIN categories c ON c.id = m.category_id
     ${REFUND_JOIN}
     WHERE ${f.sql}
     GROUP BY COALESCE(si.medicine_id, 0)`,
    f.params
  );
  return rows;
}

/* Stock and expiry for the medicines of this report. */
async function stockRows() {
  const [rows] = await pool.query(
    `SELECT medicine_id,
            SUM(quantity_available) AS quantity,
            MIN(expiry_date) AS next_expiry,
            COUNT(*) AS batches
     FROM medicine_batches
     WHERE status = 'active' AND quantity_available > 0
     GROUP BY medicine_id`
  );
  const map = new Map();
  for (const row of rows) map.set(Number(row.medicine_id), row);
  return map;
}

/* Cost of returned goods that went back to the shelf, per medicine. */
async function restockedCost(range) {
  const [rows] = await pool.query(
    `SELECT ri.medicine_id,
            COALESCE(SUM(ri.quantity * si.cost_price), 0) AS cost_back
     FROM return_items ri
     JOIN returns r ON r.id = ri.return_id AND r.status = 'completed'
     JOIN sale_items si ON si.id = ri.sale_item_id
     WHERE ri.restocked = 1 AND DATE(r.created_at) BETWEEN ? AND ?
     GROUP BY ri.medicine_id`,
    [range.from, range.to]
  );
  const map = new Map();
  for (const row of rows) map.set(Number(row.medicine_id), money(row.cost_back));
  return map;
}

function shapeItem(row, stock, costBack, previous) {
  const gross = money(row.gross);
  const refund = money(row.refund);
  const net = money(gross - refund);
  const vatIncluded = money(row.vat_included);
  const vat = gross > 0 ? money((vatIncluded * net) / gross) : 0;
  const cost = money(num(row.cost_goods) - (costBack || 0));
  const profit = money(net - vat - cost);
  const previousRevenue = previous ? money(previous.net) : 0;
  const growth =
    previousRevenue > 0 ? money(((net - previousRevenue) / previousRevenue) * 100) : net > 0 ? 100 : 0;
  const stockQty = stock ? num(stock.quantity) : 0;
  const minLevel = num(row.min_stock_level);
  const medicine = {
    name: row.name,
    strength: row.strength,
    dosage_form: row.dosage_form,
    brand_name: row.brand_name,
  };

  return {
    id: Number(row.id),
    code: row.code || null,
    name: row.name || 'Deleted medicine',
    generic_name: row.generic_name || null,
    brand_name: row.brand_name || null,
    category_id: row.category_id ? Number(row.category_id) : null,
    category: row.category || 'Uncategorised',
    strength: row.strength || null,
    dosage_form: row.dosage_form || null,
    image_url: imageService.imageFor({ ...medicine, image_url: row.image_url }),
    quantity: num(row.quantity),
    transactions: num(row.transactions),
    gross_revenue: gross,
    refund: refund,
    revenue: net,
    vat: vat,
    cost: cost,
    profit: profit,
    profit_margin: net > 0 ? money((profit / net) * 100) : 0,
    previous_revenue: previousRevenue,
    growth_percent: growth,
    current_stock: stockQty,
    min_stock_level: minLevel,
    low_stock: stockQty <= minLevel,
    out_of_stock: stockQty === 0,
    next_expiry: stock ? stock.next_expiry : null,
    batch_count: stock ? num(stock.batches) : 0,
  };
}

/* One sale count for the whole report, not the sum of the medicine rows. */
async function transactionCount(query, range) {
  const where = ["s.status <> 'cancelled'", 'DATE(s.created_at) BETWEEN ? AND ?'];
  const params = [range.from, range.to];
  if (query.staff_id) {
    where.push('s.staff_id = ?');
    params.push(Number(query.staff_id));
  }
  if (query.payment_method) {
    where.push('EXISTS (SELECT 1 FROM payments pm WHERE pm.sale_id = s.id AND pm.method = ?)');
    params.push(String(query.payment_method));
  }
  if (query.medicine_id || query.category_id || query.q) {
    where.push(
      `EXISTS (SELECT 1 FROM sale_items si2
               JOIN medicines m2 ON m2.id = si2.medicine_id
               WHERE si2.sale_id = s.id
                 ${query.medicine_id ? 'AND si2.medicine_id = ?' : ''}
                 ${query.category_id ? 'AND m2.category_id = ?' : ''}
                 ${query.q ? 'AND (si2.medicine_name LIKE ? OR m2.generic_name LIKE ? OR m2.brand_name LIKE ? OR m2.code LIKE ?)' : ''})`
    );
    if (query.medicine_id) params.push(Number(query.medicine_id));
    if (query.category_id) params.push(Number(query.category_id));
    if (query.q) {
      const term = likeTerm(query.q);
      params.push(term, term, term, term);
    }
  }
  const [rows] = await pool.query(
    `SELECT COUNT(*) AS total FROM sales s WHERE ${where.join(' AND ')}`,
    params
  );
  return Number(rows[0].total);
}

async function trend(query, range) {
  const f = filters(query, range);
  const g = groupExpression(range.group);
  const [rows] = await pool.query(
    `SELECT ${g.label} AS bucket,
            ${g.key} AS bucket_key,
            COALESCE(SUM(si.subtotal * (1 - COALESCE(rf.amount, 0) / NULLIF(s.total, 0))), 0) AS revenue,
            COALESCE(SUM(si.subtotal * (s.vat_rate / (100 + s.vat_rate))
                          * (1 - COALESCE(rf.amount, 0) / NULLIF(s.total, 0))), 0) AS vat,
            SUM(si.quantity) AS quantity,
            COUNT(DISTINCT s.id) AS transactions
     FROM sale_items si
     JOIN sales s ON s.id = si.sale_id
     LEFT JOIN medicines m ON m.id = si.medicine_id
     ${REFUND_JOIN}
     WHERE ${f.sql}
     GROUP BY ${g.key}
     ORDER BY ${g.key} ASC`,
    f.params
  );

  return rows.map((row) => ({
    label: String(row.bucket),
    key: String(row.bucket_key),
    revenue: money(row.revenue),
    vat: money(row.vat),
    quantity: num(row.quantity),
    transactions: num(row.transactions),
  }));
}

async function summary(query = {}) {
  const range = resolveRange(query);
  const rows = await medicineRows(query, range);
  const previousRows = await medicineRows(query, {
    ...range,
    from: range.previous_from,
    to: range.previous_to,
  });
  const previousByMedicine = new Map(previousRows.map((row) => [Number(row.id), row]));
  const stock = await stockRows();
  const costBack = await restockedCost(range);

  const items = rows.map((row) =>
    shapeItem(row, stock.get(Number(row.id)), costBack.get(Number(row.id)), previousByMedicine.get(Number(row.id)))
  );

  const revenue = money(items.reduce((sum, item) => sum + item.revenue, 0));
  for (const item of items) {
    item.percent_of_revenue = revenue > 0 ? money((item.revenue / revenue) * 100) : 0;
  }
  items.sort((a, b) => b.revenue - a.revenue || b.quantity - a.quantity);
  items.forEach((item, index) => {
    item.rank = index + 1;
  });

  const sortKey = query.sort || 'revenue';
  if (sortKey === 'quantity') items.sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue);
  else if (sortKey === 'transactions') items.sort((a, b) => b.transactions - a.transactions);
  else if (sortKey === 'growth') items.sort((a, b) => b.growth_percent - a.growth_percent);
  else if (sortKey === 'name') items.sort((a, b) => String(a.name).localeCompare(String(b.name)));

  const limit = query.limit === 'all' ? items.length || 1 : Math.min(Math.max(Number(query.limit) || 10, 1), 500);
  const page = Math.max(Number(query.page) || 1, 1);
  const total = items.length;
  const pages = Math.max(1, Math.ceil(total / limit));
  const pageItems = items.slice((page - 1) * limit, (page - 1) * limit + limit);

  const previousTotals = previousRows.reduce(
    (acc, row) => {
      const gross = money(row.gross);
      const net = money(gross - money(row.refund));
      acc.revenue += net;
      acc.quantity += num(row.quantity);
      return acc;
    },
    { revenue: 0, quantity: 0 }
  );

  const totals = {
    revenue,
    gross_revenue: money(items.reduce((sum, item) => sum + item.gross_revenue, 0)),
    refunds: money(items.reduce((sum, item) => sum + item.refund, 0)),
    vat: money(items.reduce((sum, item) => sum + item.vat, 0)),
    cost: money(items.reduce((sum, item) => sum + item.cost, 0)),
    profit: money(items.reduce((sum, item) => sum + item.profit, 0)),
    items_sold: items.reduce((sum, item) => sum + item.quantity, 0),
    medicine_count: total,
    transactions: await transactionCount(query, range),
    previous_revenue: money(previousTotals.revenue),
    previous_quantity: previousTotals.quantity,
  };
  totals.revenue_growth_percent =
    totals.previous_revenue > 0
      ? money(((totals.revenue - totals.previous_revenue) / totals.previous_revenue) * 100)
      : totals.revenue > 0
        ? 100
        : 0;
  totals.profit_margin = totals.revenue > 0 ? money((totals.profit / totals.revenue) * 100) : 0;

  const growing = items
    .filter((item) => item.previous_revenue > 0 && item.revenue > item.previous_revenue)
    .sort((a, b) => b.revenue - b.previous_revenue - (a.revenue - a.previous_revenue))
    .slice(0, 10);
  const declining = items
    .filter((item) => item.previous_revenue > 0 && item.revenue < item.previous_revenue)
    .sort((a, b) => a.revenue - a.previous_revenue - (b.revenue - b.previous_revenue))
    .slice(0, 10);
  const fresh = items.filter((item) => item.previous_revenue === 0 && item.revenue > 0).slice(0, 10);

  const [categories] = await pool.query(
    'SELECT id, name FROM categories WHERE is_active = 1 ORDER BY name ASC'
  );
  const [staff] = await pool.query(
    'SELECT id, full_name FROM users WHERE is_active = 1 ORDER BY full_name ASC'
  );

  return {
    range,
    totals,
    items: pageItems,
    page,
    pages,
    limit,
    total,
    growing,
    declining,
    new_sellers: fresh,
    trend: await trend(query, range),
    filters: { categories, staff },
  };
}

/* The popup behind one bar or one row. */
async function medicineDetail(id, query = {}) {
  const range = resolveRange(query);
  const rows = await medicineRows({ ...query, medicine_id: id }, range);
  if (rows.length === 0) {
    const [meds] = await pool.query(
      `SELECT m.id, m.name FROM medicines m WHERE m.id = ?`,
      [id]
    );
    if (meds.length === 0) throw new ApiError(404, 'Medicine not found.', 'not_found');
    throw new ApiError(404, 'This medicine has no sale in the selected period.', 'no_sales');
  }

  const previousRows = await medicineRows({ ...query, medicine_id: id }, {
    ...range,
    from: range.previous_from,
    to: range.previous_to,
  });
  const stock = await stockRows();
  const costBack = await restockedCost(range);
  const item = shapeItem(rows[0], stock.get(Number(id)), costBack.get(Number(id)), previousRows[0]);

  const [batches] = await pool.query(
    `SELECT id, batch_number, expiry_date, quantity_available, status
     FROM medicine_batches
     WHERE medicine_id = ? ORDER BY expiry_date ASC, id ASC`,
    [id]
  );

  const [recent] = await pool.query(
    `SELECT s.receipt_no, s.created_at, si.quantity, si.unit_price, si.subtotal, s.status
     FROM sale_items si JOIN sales s ON s.id = si.sale_id
     WHERE si.medicine_id = ? AND DATE(s.created_at) BETWEEN ? AND ?
     ORDER BY s.id DESC LIMIT 10`,
    [id, range.from, range.to]
  );

  const daily = await trend({ ...query, medicine_id: id }, { ...range, group: 'day' });

  return { range, item, batches, recent, trend: daily };
}

/* Medicines with some sales but few of them. */
async function slowMoving(query = {}, maxQuantity = 5) {
  const range = resolveRange(query);
  const rows = await medicineRows(query, range);
  const stock = await stockRows();
  const items = rows
    .filter((row) => num(row.quantity) > 0 && num(row.quantity) <= maxQuantity)
    .map((row) => shapeItem(row, stock.get(Number(row.id)), 0, null))
    .sort((a, b) => a.quantity - b.quantity);
  return { range, threshold: maxQuantity, rows: items, total: items.length };
}

/* Active medicines with no sale in the period. */
async function noSales(query = {}) {
  const range = resolveRange(query);
  const rows = await medicineRows(query, range);
  const sold = new Set(rows.map((row) => Number(row.id)));

  const where = ['m.is_active = 1'];
  const params = [];
  if (query.category_id) {
    where.push('m.category_id = ?');
    params.push(Number(query.category_id));
  }
  const term = likeTerm(query.q);
  if (term) {
    where.push('(m.name LIKE ? OR m.code LIKE ? OR m.generic_name LIKE ?)');
    params.push(term, term, term);
  }

  const [meds] = await pool.query(
    `SELECT m.id, m.code, m.name, m.generic_name, m.brand_name, m.strength, m.dosage_form,
            m.category_id, c.name AS category, m.image_url, m.min_stock_level,
            COALESCE(st.qty, 0) AS quantity, st.next_expiry, COALESCE(st.batches, 0) AS batches
     FROM medicines m
     LEFT JOIN categories c ON c.id = m.category_id
     LEFT JOIN (
       SELECT medicine_id, SUM(quantity_available) AS qty, MIN(expiry_date) AS next_expiry, COUNT(*) AS batches
       FROM medicine_batches
       WHERE status = 'active' AND quantity_available > 0
       GROUP BY medicine_id
     ) st ON st.medicine_id = m.id
     WHERE ${where.join(' AND ')}
     ORDER BY m.name ASC`,
    params
  );

  const items = meds
    .filter((med) => !sold.has(Number(med.id)))
    .map((med) => ({
      id: Number(med.id),
      code: med.code,
      name: med.name,
      generic_name: med.generic_name,
      brand_name: med.brand_name,
      category: med.category || 'Uncategorised',
      strength: med.strength,
      dosage_form: med.dosage_form,
      image_url: imageService.imageFor(med),
      quantity: 0,
      transactions: 0,
      revenue: 0,
      current_stock: num(med.quantity),
      min_stock_level: num(med.min_stock_level),
      low_stock: num(med.quantity) <= num(med.min_stock_level),
      out_of_stock: num(med.quantity) === 0,
      next_expiry: med.next_expiry,
      batch_count: num(med.batches),
    }));

  return { range, rows: items, total: items.length };
}

/* Revenue, VAT and profit per period, plus a per-rate VAT table. */
async function profit(query = {}) {
  const range = resolveRange(query);
  const f = filters(query, range);
  const g = groupExpression(range.group);
  const [rows] = await pool.query(
    `SELECT ${g.label} AS bucket,
            ${g.key} AS bucket_key,
            COALESCE(SUM(si.subtotal * (1 - COALESCE(rf.amount, 0) / NULLIF(s.total, 0))), 0) AS revenue,
            COALESCE(SUM(si.subtotal * (s.vat_rate / (100 + s.vat_rate))
                          * (1 - COALESCE(rf.amount, 0) / NULLIF(s.total, 0))), 0) AS vat,
            COALESCE(SUM(si.cost_price * si.quantity), 0) AS cost
     FROM sale_items si
     JOIN sales s ON s.id = si.sale_id
     LEFT JOIN medicines m ON m.id = si.medicine_id
     ${REFUND_JOIN}
     WHERE ${f.sql}
     GROUP BY ${g.key}
     ORDER BY ${g.key} ASC`,
    f.params
  );

  const returnLabel = g.label.replace(/s\.created_at/g, 'r.created_at');
  const returnKey = g.key.replace(/s\.created_at/g, 'r.created_at');
  const [returnRows] = await pool.query(
    `SELECT ${returnLabel} AS bucket,
            ${returnKey} AS bucket_key,
            COALESCE(SUM(ri.quantity * si.cost_price), 0) AS cost_back
     FROM return_items ri
     JOIN returns r ON r.id = ri.return_id AND r.status = 'completed'
     JOIN sale_items si ON si.id = ri.sale_item_id
     WHERE ri.restocked = 1 AND DATE(r.created_at) BETWEEN ? AND ?
     GROUP BY ${returnKey}`,
    [range.from, range.to]
  );
  const backByBucket = new Map(returnRows.map((row) => [String(row.bucket_key), money(row.cost_back)]));

  const list = rows.map((row) => {
    const revenue = money(row.revenue);
    const vat = money(row.vat);
    const cost = money(num(row.cost) - (backByBucket.get(String(row.bucket_key)) || 0));
    return {
      label: String(row.bucket),
      revenue,
      vat,
      cost,
      profit: money(revenue - vat - cost),
    };
  });

  const total = list.reduce(
    (acc, row) => {
      acc.revenue += row.revenue;
      acc.vat += row.vat;
      acc.cost += row.cost;
      acc.profit += row.profit;
      return acc;
    },
    { revenue: 0, vat: 0, cost: 0, profit: 0 }
  );
  for (const key of Object.keys(total)) total[key] = money(total[key]);

  const [vatRows] = await pool.query(
    `SELECT s.vat_rate,
            COUNT(DISTINCT s.id) AS transactions,
            COALESCE(SUM(si.subtotal * (1 - COALESCE(rf.amount, 0) / NULLIF(s.total, 0))), 0) AS revenue,
            COALESCE(SUM(si.subtotal * (s.vat_rate / (100 + s.vat_rate))
                          * (1 - COALESCE(rf.amount, 0) / NULLIF(s.total, 0))), 0) AS vat
     FROM sale_items si
     JOIN sales s ON s.id = si.sale_id
     LEFT JOIN medicines m ON m.id = si.medicine_id
     ${REFUND_JOIN}
     WHERE ${f.sql}
     GROUP BY s.vat_rate
     ORDER BY s.vat_rate ASC`,
    f.params
  );

  return {
    range,
    rows: list,
    totals: total,
    vat_rates: vatRows.map((row) => ({
      vat_rate: money(row.vat_rate),
      transactions: num(row.transactions),
      revenue: money(row.revenue),
      vat: money(row.vat),
    })),
  };
}

module.exports = { summary, medicineDetail, slowMoving, noSales, profit, resolveRange };
