-- Biftu Pharmacy Management System
-- Migration 002: roles, permissions and the role-permission matrix
--
-- Four fixed roles. Permissions are checked on the backend for every
-- protected action. The frontend only hides what a role cannot use.

INSERT IGNORE INTO roles (name, label) VALUES
  ('owner', 'Super Admin / Pharmacy Owner'),
  ('pharmacist', 'Pharmacist'),
  ('cashier', 'Cashier'),
  ('inventory_manager', 'Inventory Manager');

INSERT IGNORE INTO permissions (code, label) VALUES
  ('medicines.view', 'View medicines and batches'),
  ('medicines.manage', 'Add and edit medicines'),
  ('categories.manage', 'Manage medicine categories'),
  ('manufacturers.manage', 'Manage manufacturers'),
  ('suppliers.view', 'View suppliers'),
  ('suppliers.manage', 'Add and edit suppliers'),
  ('purchases.view', 'View purchases'),
  ('purchases.manage', 'Create and receive purchases'),
  ('inventory.view', 'View stock levels and movements'),
  ('inventory.adjust', 'Adjust stock with a recorded reason'),
  ('sales.create', 'Make a sale'),
  ('sales.view', 'View sales and receipts'),
  ('sales.cancel', 'Cancel a sale'),
  ('returns.manage', 'Process sales returns'),
  ('reports.view', 'View sales and inventory reports'),
  ('reports.finance', 'View cost, profit and finance reports'),
  ('customers.view', 'View customer records'),
  ('orders.review', 'Review and confirm online orders'),
  ('users.manage', 'Add and edit staff accounts'),
  ('settings.manage', 'Change pharmacy settings'),
  ('audit.view', 'View audit logs and login activity'),
  ('notifications.view', 'View system notifications');

-- Owner: every permission.
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE r.name = 'owner';

-- Pharmacist: clinical and sales work, no staff or settings control.
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
  'medicines.view', 'medicines.manage', 'categories.manage', 'manufacturers.manage',
  'suppliers.view', 'purchases.view', 'inventory.view', 'inventory.adjust',
  'sales.create', 'sales.view', 'sales.cancel', 'returns.manage',
  'reports.view', 'reports.finance', 'customers.view', 'orders.review',
  'notifications.view'
)
WHERE r.name = 'pharmacist';

-- Cashier: selling and reading only.
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
  'medicines.view', 'sales.create', 'sales.view', 'notifications.view'
)
WHERE r.name = 'cashier';

-- Inventory manager: stock, purchases and suppliers.
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
  'medicines.view', 'medicines.manage', 'categories.manage', 'manufacturers.manage',
  'suppliers.view', 'suppliers.manage', 'purchases.view', 'purchases.manage',
  'inventory.view', 'inventory.adjust', 'reports.view', 'notifications.view'
)
WHERE r.name = 'inventory_manager';
