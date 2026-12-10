-- Biftu Pharmacy Management System
-- Migration 001: initial schema
-- Author: Eyob Assefa
--
-- Rules used here:
--  - Money is DECIMAL(12,2).
--  - Quantities are signed only in stock_movements. Batch stock is never negative.
--  - A sale line points to one batch, so expiry data is never lost.
--  - No row is hard-deleted if it holds business history.

-- ---------------------------------------------------------------------------
-- Roles and permissions
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS roles (
  id TINYINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(40) NOT NULL,
  label VARCHAR(80) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_roles_name (name)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS permissions (
  id SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(60) NOT NULL,
  label VARCHAR(120) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_permissions_code (code)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id TINYINT UNSIGNED NOT NULL,
  permission_id SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  CONSTRAINT fk_role_permissions_role
    FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE CASCADE,
  CONSTRAINT fk_role_permissions_permission
    FOREIGN KEY (permission_id) REFERENCES permissions (id) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Staff and customers
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  username VARCHAR(60) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role_id TINYINT UNSIGNED NOT NULL,
  phone VARCHAR(40) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  must_change_password TINYINT(1) NOT NULL DEFAULT 0,
  last_login_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_users_username (username),
  KEY idx_users_role (role_id),
  KEY idx_users_active (is_active),
  CONSTRAINT fk_users_role FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE RESTRICT
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS customers (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  phone VARCHAR(40) NOT NULL,
  email VARCHAR(120) NULL,
  password_hash VARCHAR(255) NOT NULL,
  address VARCHAR(255) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  last_login_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_customers_phone (phone),
  UNIQUE KEY uq_customers_email (email)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Catalog
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS categories (
  id SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  description VARCHAR(255) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_categories_name (name)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS manufacturers (
  id SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  country VARCHAR(80) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_manufacturers_name (name)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS suppliers (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  contact_person VARCHAR(120) NULL,
  phone VARCHAR(40) NULL,
  email VARCHAR(120) NULL,
  address VARCHAR(255) NULL,
  business_info VARCHAR(255) NULL,
  notes VARCHAR(500) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_suppliers_name (name),
  KEY idx_suppliers_active (is_active)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS medicines (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  generic_name VARCHAR(150) NULL,
  brand_name VARCHAR(150) NULL,
  category_id SMALLINT UNSIGNED NULL,
  manufacturer_id SMALLINT UNSIGNED NULL,
  dosage_form VARCHAR(40) NULL,
  strength VARCHAR(40) NULL,
  unit VARCHAR(30) NOT NULL DEFAULT 'Tablet',
  barcode VARCHAR(60) NULL,
  description VARCHAR(500) NULL,
  prescription_type ENUM('otc', 'prescription', 'controlled') NOT NULL DEFAULT 'otc',
  selling_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  purchase_cost DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  min_stock_level INT UNSIGNED NOT NULL DEFAULT 10,
  storage_instructions VARCHAR(255) NULL,
  requires_prescription TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_medicines_barcode (barcode),
  KEY idx_medicines_name (name),
  KEY idx_medicines_generic (generic_name),
  KEY idx_medicines_category (category_id),
  KEY idx_medicines_active (is_active),
  CONSTRAINT fk_medicines_category
    FOREIGN KEY (category_id) REFERENCES categories (id) ON DELETE SET NULL,
  CONSTRAINT fk_medicines_manufacturer
    FOREIGN KEY (manufacturer_id) REFERENCES manufacturers (id) ON DELETE SET NULL
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Purchases and batches
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS purchases (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  po_number VARCHAR(40) NOT NULL,
  supplier_id INT UNSIGNED NOT NULL,
  supplier_invoice_no VARCHAR(80) NULL,
  status ENUM('draft', 'ordered', 'received', 'cancelled') NOT NULL DEFAULT 'draft',
  order_date DATE NOT NULL,
  received_date DATE NULL,
  subtotal DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  discount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  total DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  notes VARCHAR(500) NULL,
  created_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_purchases_po (po_number),
  KEY idx_purchases_supplier (supplier_id),
  KEY idx_purchases_status (status),
  KEY idx_purchases_date (order_date),
  CONSTRAINT fk_purchases_supplier
    FOREIGN KEY (supplier_id) REFERENCES suppliers (id) ON DELETE RESTRICT,
  CONSTRAINT fk_purchases_user
    FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS purchase_items (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  purchase_id INT UNSIGNED NOT NULL,
  medicine_id INT UNSIGNED NOT NULL,
  batch_number VARCHAR(60) NOT NULL,
  manufacture_date DATE NULL,
  expiry_date DATE NOT NULL,
  quantity_ordered INT UNSIGNED NOT NULL DEFAULT 0,
  quantity_received INT UNSIGNED NOT NULL DEFAULT 0,
  purchase_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  selling_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  UNIQUE KEY uq_purchase_items_batch (purchase_id, medicine_id, batch_number),
  KEY idx_purchase_items_purchase (purchase_id),
  KEY idx_purchase_items_medicine (medicine_id),
  CONSTRAINT fk_purchase_items_purchase
    FOREIGN KEY (purchase_id) REFERENCES purchases (id) ON DELETE CASCADE,
  CONSTRAINT fk_purchase_items_medicine
    FOREIGN KEY (medicine_id) REFERENCES medicines (id) ON DELETE RESTRICT
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS medicine_batches (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  medicine_id INT UNSIGNED NOT NULL,
  batch_number VARCHAR(60) NOT NULL,
  supplier_id INT UNSIGNED NULL,
  purchase_id INT UNSIGNED NULL,
  manufacture_date DATE NULL,
  expiry_date DATE NOT NULL,
  quantity_received INT UNSIGNED NOT NULL DEFAULT 0,
  quantity_available INT UNSIGNED NOT NULL DEFAULT 0,
  purchase_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  selling_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  status ENUM('active', 'quarantined', 'expired', 'disposed') NOT NULL DEFAULT 'active',
  received_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_batches_medicine_number (medicine_id, batch_number),
  KEY idx_batches_medicine (medicine_id),
  KEY idx_batches_expiry (expiry_date),
  KEY idx_batches_status (status),
  KEY idx_batches_available (medicine_id, expiry_date, quantity_available),
  CONSTRAINT fk_batches_medicine
    FOREIGN KEY (medicine_id) REFERENCES medicines (id) ON DELETE RESTRICT,
  CONSTRAINT fk_batches_supplier
    FOREIGN KEY (supplier_id) REFERENCES suppliers (id) ON DELETE SET NULL,
  CONSTRAINT fk_batches_purchase
    FOREIGN KEY (purchase_id) REFERENCES purchases (id) ON DELETE SET NULL
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Sales, payments and returns
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS sales (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  receipt_no VARCHAR(40) NOT NULL,
  channel ENUM('pos', 'online') NOT NULL DEFAULT 'pos',
  customer_id INT UNSIGNED NULL,
  staff_id INT UNSIGNED NULL,
  status ENUM('completed', 'pending_review', 'confirmed', 'cancelled', 'returned') NOT NULL DEFAULT 'completed',
  payment_status ENUM('unpaid', 'partial', 'paid', 'refunded') NOT NULL DEFAULT 'unpaid',
  prescription_status ENUM('not_required', 'pending', 'approved', 'rejected') NOT NULL DEFAULT 'not_required',
  subtotal DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  discount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  total DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  note VARCHAR(500) NULL,
  cancelled_by INT UNSIGNED NULL,
  cancel_reason VARCHAR(255) NULL,
  cancelled_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_sales_receipt (receipt_no),
  KEY idx_sales_created (created_at),
  KEY idx_sales_customer (customer_id),
  KEY idx_sales_staff (staff_id),
  KEY idx_sales_status (status),
  CONSTRAINT fk_sales_customer
    FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE SET NULL,
  CONSTRAINT fk_sales_staff
    FOREIGN KEY (staff_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT chk_sales_totals CHECK (total >= 0 AND discount >= 0 AND discount <= subtotal)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sale_items (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  sale_id INT UNSIGNED NOT NULL,
  medicine_id INT UNSIGNED NULL,
  batch_id INT UNSIGNED NULL,
  medicine_name VARCHAR(150) NOT NULL,
  unit VARCHAR(30) NOT NULL DEFAULT 'Tablet',
  unit_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  cost_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  quantity INT UNSIGNED NOT NULL,
  subtotal DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  KEY idx_sale_items_sale (sale_id),
  KEY idx_sale_items_medicine (medicine_id),
  KEY idx_sale_items_batch (batch_id),
  CONSTRAINT fk_sale_items_sale
    FOREIGN KEY (sale_id) REFERENCES sales (id) ON DELETE CASCADE,
  CONSTRAINT fk_sale_items_medicine
    FOREIGN KEY (medicine_id) REFERENCES medicines (id) ON DELETE SET NULL,
  CONSTRAINT fk_sale_items_batch
    FOREIGN KEY (batch_id) REFERENCES medicine_batches (id) ON DELETE SET NULL,
  CONSTRAINT chk_sale_items_quantity CHECK (quantity > 0)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payments (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  sale_id INT UNSIGNED NOT NULL,
  method ENUM('cash', 'telebirr', 'cbe_birr', 'bank_transfer', 'card') NOT NULL DEFAULT 'cash',
  amount DECIMAL(12, 2) NOT NULL,
  reference VARCHAR(80) NULL,
  received_by INT UNSIGNED NULL,
  paid_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_payments_sale (sale_id),
  KEY idx_payments_paid_at (paid_at),
  CONSTRAINT fk_payments_sale
    FOREIGN KEY (sale_id) REFERENCES sales (id) ON DELETE CASCADE,
  CONSTRAINT fk_payments_user
    FOREIGN KEY (received_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT chk_payments_amount CHECK (amount > 0)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS returns (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  return_no VARCHAR(40) NOT NULL,
  sale_id INT UNSIGNED NOT NULL,
  reason VARCHAR(255) NOT NULL,
  status ENUM('pending', 'approved', 'rejected', 'completed') NOT NULL DEFAULT 'pending',
  refund_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  refund_method ENUM('cash', 'telebirr', 'cbe_birr', 'bank_transfer', 'card', 'none') NOT NULL DEFAULT 'none',
  approved_by INT UNSIGNED NULL,
  created_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_returns_no (return_no),
  KEY idx_returns_sale (sale_id),
  KEY idx_returns_status (status),
  CONSTRAINT fk_returns_sale
    FOREIGN KEY (sale_id) REFERENCES sales (id) ON DELETE RESTRICT,
  CONSTRAINT fk_returns_approved_by
    FOREIGN KEY (approved_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_returns_created_by
    FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS return_items (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  return_id INT UNSIGNED NOT NULL,
  sale_item_id INT UNSIGNED NULL,
  medicine_id INT UNSIGNED NULL,
  batch_id INT UNSIGNED NULL,
  quantity INT UNSIGNED NOT NULL,
  unit_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  item_condition ENUM('sellable', 'quarantine', 'damaged') NOT NULL DEFAULT 'quarantine',
  restocked TINYINT(1) NOT NULL DEFAULT 0,
  KEY idx_return_items_return (return_id),
  KEY idx_return_items_sale_item (sale_item_id),
  CONSTRAINT fk_return_items_return
    FOREIGN KEY (return_id) REFERENCES returns (id) ON DELETE CASCADE,
  CONSTRAINT fk_return_items_sale_item
    FOREIGN KEY (sale_item_id) REFERENCES sale_items (id) ON DELETE SET NULL,
  CONSTRAINT fk_return_items_medicine
    FOREIGN KEY (medicine_id) REFERENCES medicines (id) ON DELETE SET NULL,
  CONSTRAINT fk_return_items_batch
    FOREIGN KEY (batch_id) REFERENCES medicine_batches (id) ON DELETE SET NULL,
  CONSTRAINT chk_return_items_quantity CHECK (quantity > 0)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Stock movements
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS stock_movements (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  medicine_id INT UNSIGNED NOT NULL,
  batch_id INT UNSIGNED NULL,
  type ENUM('purchase', 'sale', 'return', 'adjustment', 'disposal') NOT NULL,
  quantity_change INT NOT NULL,
  quantity_before INT NOT NULL,
  quantity_after INT NOT NULL,
  reason VARCHAR(255) NULL,
  reference_type VARCHAR(30) NULL,
  reference_id INT UNSIGNED NULL,
  user_id INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_stock_created (created_at),
  KEY idx_stock_medicine (medicine_id),
  KEY idx_stock_batch (batch_id),
  KEY idx_stock_type (type),
  KEY idx_stock_reference (reference_type, reference_id),
  CONSTRAINT fk_stock_medicine
    FOREIGN KEY (medicine_id) REFERENCES medicines (id) ON DELETE RESTRICT,
  CONSTRAINT fk_stock_batch
    FOREIGN KEY (batch_id) REFERENCES medicine_batches (id) ON DELETE SET NULL,
  CONSTRAINT fk_stock_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT chk_stock_change CHECK (quantity_change <> 0),
  CONSTRAINT chk_stock_balance CHECK (quantity_after = quantity_before + quantity_change)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Notifications, audit and login activity
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS notifications (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  customer_id INT UNSIGNED NULL,
  type VARCHAR(50) NOT NULL,
  title VARCHAR(150) NOT NULL,
  message VARCHAR(500) NULL,
  link VARCHAR(255) NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_notifications_customer (customer_id, is_read, created_at),
  CONSTRAINT fk_notifications_customer
    FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  actor_type ENUM('user', 'customer', 'system') NOT NULL,
  actor_id INT UNSIGNED NULL,
  action VARCHAR(80) NOT NULL,
  entity VARCHAR(60) NULL,
  entity_id INT UNSIGNED NULL,
  old_values JSON NULL,
  new_values JSON NULL,
  ip VARCHAR(45) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_audit_created (created_at),
  KEY idx_audit_actor (actor_type, actor_id),
  KEY idx_audit_entity (entity, entity_id),
  KEY idx_audit_action (action)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS login_activity (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  actor_type ENUM('user', 'customer') NOT NULL,
  actor_id INT UNSIGNED NULL,
  username_tried VARCHAR(120) NULL,
  success TINYINT(1) NOT NULL DEFAULT 0,
  ip VARCHAR(45) NULL,
  user_agent VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_login_created (created_at),
  KEY idx_login_actor (actor_type, actor_id),
  KEY idx_login_success (success, created_at)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Pharmacy settings (one row)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS pharmacy_settings (
  id TINYINT UNSIGNED NOT NULL DEFAULT 1,
  name VARCHAR(150) NOT NULL DEFAULT 'Biftu Pharmacy',
  address VARCHAR(255) NOT NULL DEFAULT 'Jimma, Ethiopia',
  phone VARCHAR(40) NULL,
  email VARCHAR(120) NULL,
  tin VARCHAR(40) NULL,
  logo_path VARCHAR(255) NULL,
  currency CHAR(3) NOT NULL DEFAULT 'ETB',
  expiry_alert_days SMALLINT UNSIGNED NOT NULL DEFAULT 90,
  receipt_footer VARCHAR(255) NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT chk_settings_single_row CHECK (id = 1)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Sessions (express-mysql-session format, two separate scopes)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS sessions (
  session_id VARCHAR(128) NOT NULL DEFAULT '',
  expires INT UNSIGNED NOT NULL,
  data MEDIUMTEXT NULL,
  PRIMARY KEY (session_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_bin;

CREATE TABLE IF NOT EXISTS customer_sessions (
  session_id VARCHAR(128) NOT NULL DEFAULT '',
  expires INT UNSIGNED NOT NULL,
  data MEDIUMTEXT NULL,
  PRIMARY KEY (session_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_bin;
