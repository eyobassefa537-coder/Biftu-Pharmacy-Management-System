-- Biftu Pharmacy Management System
-- Migration 010: customer online orders, delivery address and online payments
--
-- Additive only. The POS `sales` table is not changed. An online order is
-- reviewed by staff before stock is taken from the batches.

CREATE TABLE IF NOT EXISTS orders (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_no VARCHAR(40) NOT NULL,
  customer_id INT UNSIGNED NOT NULL,
  client_reference VARCHAR(64) NOT NULL,
  status ENUM('pending', 'approved', 'rejected', 'cancelled', 'delivered') NOT NULL DEFAULT 'pending',
  payment_method ENUM('online', 'pickup') NOT NULL DEFAULT 'online',
  payment_status ENUM('unpaid', 'pending', 'paid', 'failed', 'refunded') NOT NULL DEFAULT 'unpaid',
  subtotal DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  vat_rate DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
  vat_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  delivery_fee DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  total DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  delivery_name VARCHAR(120) NOT NULL,
  delivery_phone VARCHAR(40) NOT NULL,
  delivery_city VARCHAR(100) NOT NULL,
  delivery_area VARCHAR(120) NOT NULL,
  delivery_address VARCHAR(255) NOT NULL,
  delivery_note VARCHAR(255) NULL,
  admin_note VARCHAR(500) NULL,
  reviewed_by INT UNSIGNED NULL,
  reviewed_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_orders_no (order_no),
  UNIQUE KEY uq_orders_client_ref (client_reference),
  KEY idx_orders_customer (customer_id, created_at),
  KEY idx_orders_status (status),
  KEY idx_orders_payment (payment_status),
  CONSTRAINT fk_orders_customer
    FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE RESTRICT,
  CONSTRAINT fk_orders_reviewer
    FOREIGN KEY (reviewed_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT chk_orders_totals CHECK (total >= 0 AND subtotal >= 0 AND vat_amount >= 0 AND delivery_fee >= 0)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS order_items (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id INT UNSIGNED NOT NULL,
  medicine_id INT UNSIGNED NULL,
  medicine_name VARCHAR(150) NOT NULL,
  unit VARCHAR(30) NOT NULL DEFAULT 'Tablet',
  unit_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  quantity INT UNSIGNED NOT NULL,
  subtotal DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  requires_prescription TINYINT(1) NOT NULL DEFAULT 0,
  KEY idx_order_items_order (order_id),
  KEY idx_order_items_medicine (medicine_id),
  CONSTRAINT fk_order_items_order
    FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE,
  CONSTRAINT fk_order_items_medicine
    FOREIGN KEY (medicine_id) REFERENCES medicines (id) ON DELETE SET NULL,
  CONSTRAINT chk_order_items_quantity CHECK (quantity > 0)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS order_status_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id INT UNSIGNED NOT NULL,
  status VARCHAR(20) NOT NULL,
  note VARCHAR(500) NULL,
  changed_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_order_history_order (order_id),
  CONSTRAINT fk_order_history_order
    FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE,
  CONSTRAINT fk_order_history_user
    FOREIGN KEY (changed_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS online_payments (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id INT UNSIGNED NOT NULL,
  provider VARCHAR(30) NOT NULL DEFAULT 'chapa',
  tx_ref VARCHAR(80) NOT NULL,
  provider_ref VARCHAR(120) NULL,
  amount DECIMAL(12, 2) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'ETB',
  status ENUM('initialized', 'pending', 'paid', 'failed', 'cancelled') NOT NULL DEFAULT 'initialized',
  checkout_url VARCHAR(500) NULL,
  paid_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_online_payments_tx (tx_ref),
  KEY idx_online_payments_order (order_id),
  CONSTRAINT fk_online_payments_order
    FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;
