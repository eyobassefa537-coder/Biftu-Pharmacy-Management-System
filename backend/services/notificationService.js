/*
 * Staff notifications.
 *
 * Nothing is stored: every item is read from the live data, so a notice
 * disappears when the problem is fixed. Each item says what to do next.
 */
const { pool } = require('../config/db');
const { ApiError } = require('../utils/errors');
const inventoryService = require('./inventoryService');
const purchaseService = require('./purchaseService');

function money(value) {
  return Number(Number(value || 0).toFixed(2));
}

async function securityEvents() {
  const [failed] = await pool.query(
    `SELECT username_tried, ip, reason, created_at
     FROM login_activity
     WHERE success = 0 AND created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)
     ORDER BY id DESC LIMIT 25`
  );
  const [locked] = await pool.query(
    `SELECT id, full_name, username, locked_until
     FROM users
     WHERE locked_until IS NOT NULL AND locked_until > NOW()
     ORDER BY locked_until ASC`
  );
  const [recent] = await pool.query(
    `SELECT u.full_name, a.action, a.entity, a.created_at
     FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
     WHERE a.created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
       AND a.action IN ('settings.update', 'user.role', 'user.status', 'security.2fa.enable', 'security.2fa.disable')
     ORDER BY a.id DESC LIMIT 15`
  );
  return { failed_logins: failed, locked_accounts: locked, recent_changes: recent };
}

async function inventoryChanges() {
  const [rows] = await pool.query(
    `SELECT sm.id, m.name AS medicine_name, m.code, sm.type, sm.quantity_change,
            sm.quantity_after, sm.reason, sm.created_at, u.full_name AS staff_name
     FROM stock_movements sm
     JOIN medicines m ON m.id = sm.medicine_id
     LEFT JOIN users u ON u.id = sm.user_id
     WHERE sm.type IN ('adjustment', 'disposal')
       AND sm.created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
     ORDER BY sm.id DESC LIMIT 25`
  );
  return rows;
}

/* Customer orders that need staff action: new orders and bank receipts
   waiting for cashier verification. Read live from the orders tables. */
async function orderNotices() {
  const [pendingVerify] = await pool.query(
    `SELECT o.id, o.order_no, o.total, o.payment_method, o.payment_status, o.created_at,
            c.full_name AS customer_name, c.phone AS customer_phone,
            pp.id AS proof_id, pp.bank_reference, pp.amount AS proof_amount, pp.created_at AS proof_created
     FROM orders o
     JOIN customers c ON c.id = o.customer_id
     JOIN (
       SELECT p.* FROM order_payment_proofs p
       JOIN (
         SELECT order_id, MAX(id) AS max_id FROM order_payment_proofs GROUP BY order_id
       ) latest ON latest.max_id = p.id
     ) pp ON pp.order_id = o.id
     WHERE pp.status = 'submitted' AND o.payment_status = 'pending_verification'
       AND o.status NOT IN ('cancelled', 'rejected', 'delivered')
     ORDER BY pp.created_at ASC, o.id ASC LIMIT 25`
  );
  const [newOrders] = await pool.query(
    `SELECT o.id, o.order_no, o.total, o.payment_method, o.payment_status, o.fulfillment, o.created_at,
            c.full_name AS customer_name, c.phone AS customer_phone
     FROM orders o JOIN customers c ON c.id = o.customer_id
     WHERE o.status = 'pending' AND o.payment_status IN ('unpaid', 'failed')
     ORDER BY o.id DESC LIMIT 25`
  );
  return { pending_verify: pendingVerify, new_orders: newOrders };
}

function paymentMethodText(method) {
  if (method === 'bank_transfer') return 'Bank transfer';
  if (method === 'online') return 'Pay online';
  return 'Pay at pickup / on delivery';
}

async function all() {
  const stock = await inventoryService.alerts();
  const pending = await purchaseService.pendingPurchases(50);
  const security = await securityEvents();
  const changes = await inventoryChanges();
  const orders = await orderNotices();

  const items = [];

  for (const row of orders.pending_verify) {
    items.push({
      id: 'verify-' + row.proof_id,
      kind: 'payment_verification',
      severity: 'danger',
      title: `Verify bank transfer: ${row.order_no}`,
      detail: `${row.customer_name} · ${row.customer_phone} · ${money(row.total)} ETB · ref ${row.bank_reference} · transferred ${money(row.proof_amount)} ETB. Receipt uploaded; the payment is not approved yet.`,
      action: { label: 'Verify receipt', view: '#orders' },
    });
  }
  for (const row of orders.new_orders) {
    items.push({
      id: 'order-' + row.id,
      kind: 'new_order',
      severity: 'info',
      title: `New order ${row.order_no} needs review`,
      detail: `${row.customer_name} · ${row.customer_phone} · ${money(row.total)} ETB · ${row.fulfillment === 'pickup' ? 'Pickup at pharmacy' : 'Delivery'} · ${paymentMethodText(row.payment_method)} · not paid yet.`,
      action: { label: 'Open orders', view: '#orders' },
    });
  }
  for (const med of stock.out_of_stock) {
    items.push({
      id: 'out-' + med.id,
      kind: 'out_of_stock',
      severity: 'danger',
      title: `${med.name} is out of stock`,
      detail: `Code ${med.code}. Minimum stock ${med.min_stock_level} ${med.unit}.`,
      action: { label: 'Open inventory', view: '#inventory' },
    });
  }
  for (const med of stock.low_stock) {
    items.push({
      id: 'low-' + med.id,
      kind: 'low_stock',
      severity: 'warn',
      title: `${med.name} is low`,
      detail: `${med.quantity} ${med.unit} left. Minimum stock ${med.min_stock_level}.`,
      action: { label: 'Reorder', view: '#purchases' },
    });
  }
  for (const batch of stock.expired) {
    items.push({
      id: 'expired-' + batch.batch_id,
      kind: 'expired',
      severity: 'danger',
      title: `${batch.name} has expired stock`,
      detail: `Batch ${batch.batch_number} expired ${batch.expiry_date} with ${batch.quantity_available} ${batch.unit} left. Selling it is blocked.`,
      action: { label: 'Remove from shelf', view: '#inventory' },
    });
  }
  for (const batch of stock.expiring) {
    items.push({
      id: 'expiring-' + batch.batch_id,
      kind: 'expiring',
      severity: 'warn',
      title: `${batch.name} expires in ${batch.days_to_expiry} day(s)`,
      detail: `Batch ${batch.batch_number} expires ${batch.expiry_date} with ${batch.quantity_available} ${batch.unit} left.`,
      action: { label: 'Plan a discount or return', view: '#inventory' },
    });
  }
  for (const purchase of pending) {
    items.push({
      id: 'purchase-' + purchase.id,
      kind: 'pending_purchase',
      severity: 'info',
      title: `Purchase ${purchase.po_number} is not received`,
      detail: `${purchase.supplier_name} · ${purchase.item_count} item(s) · ${money(purchase.total)} ETB. No stock has been added yet.`,
      action: { label: 'Receive or review', view: '#purchases' },
    });
  }
  for (const account of security.locked_accounts) {
    items.push({
      id: 'locked-' + account.id,
      kind: 'security',
      severity: 'danger',
      title: `Account ${account.username} is locked`,
      detail: `${account.full_name} is locked until ${String(account.locked_until).replace('T', ' ').slice(0, 16)} after failed sign-ins.`,
      action: { label: 'Open staff accounts', view: '#staff' },
    });
  }
  if (security.failed_logins.length > 0) {
    items.push({
      id: 'failed-logins',
      kind: 'security',
      severity: 'warn',
      title: `${security.failed_logins.length} failed sign-in attempt(s) in 24 hours`,
      detail: security.failed_logins
        .slice(0, 3)
        .map((row) => `${row.username_tried || 'unknown'} from ${row.ip || 'unknown IP'}`)
        .join(' · '),
      action: { label: 'See the security log', view: '#account' },
    });
  }
  for (const change of security.recent_changes) {
    items.push({
      id: 'audit-' + change.created_at + '-' + change.action,
      kind: 'security',
      severity: 'info',
      title: `Security change: ${change.action}`,
      detail: `${change.full_name || 'System'} · ${String(change.created_at).replace('T', ' ').slice(0, 16)}`,
      action: { label: 'See the security log', view: '#account' },
    });
  }
  for (const row of changes) {
    items.push({
      id: 'change-' + row.id,
      kind: 'inventory_change',
      severity: row.type === 'disposal' ? 'warn' : 'info',
      title: `${row.medicine_name}: stock ${row.type}`,
      detail: `${row.quantity_change > 0 ? '+' : ''}${row.quantity_change} · ${row.reason || 'No reason given'} · ${row.staff_name || 'unknown staff'}`,
      action: { label: 'See stock movements', view: '#stock' },
    });
  }

  const counts = {
    total: items.length,
    low_stock: stock.counts.low_stock,
    out_of_stock: stock.counts.out_of_stock,
    expired: stock.counts.expired,
    expiring: stock.counts.expiring,
    pending_purchases: pending.length,
    security:
      security.failed_logins.length > 0 || security.locked_accounts.length > 0
        ? security.failed_logins.length + security.locked_accounts.length
        : 0,
    inventory_changes: changes.length,
    pending_orders: orders.new_orders.length,
    pending_verification: orders.pending_verify.length,
    orders: orders.new_orders.length + orders.pending_verify.length,
  };

  return {
    generated_at: new Date().toISOString(),
    expiry_alert_days: stock.expiry_alert_days,
    counts,
    items,
    groups: {
      orders: counts.orders,
      stock: stock.low_stock.length + stock.out_of_stock.length,
      expiry: stock.expired.length + stock.expiring.length,
      purchases: pending.length,
      security: counts.security,
      inventory_changes: changes.length,
    },
    detail: {
      orders,
      low_stock: stock.low_stock,
      out_of_stock: stock.out_of_stock,
      expired: stock.expired,
      expiring: stock.expiring,
      pending_purchases: pending,
      security,
      inventory_changes: changes,
    },
  };
}

module.exports = { all };
