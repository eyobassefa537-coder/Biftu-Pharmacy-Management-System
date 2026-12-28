-- Biftu Pharmacy Management System
-- Migration 011: bank transfer payment, payment proof, order stages and delivery record
--
-- Additive only. Existing orders keep their status, payment state and totals.
-- Bank account fields stay NULL until the owner enters the real details.
-- No bank balance and no automatic bank confirmation is stored here.
--
-- One change per ALTER statement keeps the migration valid on TiDB.

ALTER TABLE pharmacy_settings
  ADD COLUMN bank_name VARCHAR(120) NULL AFTER receipt_header;

ALTER TABLE pharmacy_settings
  ADD COLUMN bank_account_name VARCHAR(150) NULL AFTER bank_name;

ALTER TABLE pharmacy_settings
  ADD COLUMN bank_account_number VARCHAR(60) NULL AFTER bank_account_name;

ALTER TABLE pharmacy_settings
  ADD COLUMN bank_branch VARCHAR(120) NULL AFTER bank_account_number;

ALTER TABLE pharmacy_settings
  ADD COLUMN bank_transfer_instructions VARCHAR(500) NULL AFTER bank_branch;

ALTER TABLE orders
  MODIFY COLUMN status ENUM('pending', 'approved', 'preparing', 'ready', 'out_for_delivery', 'delivered', 'rejected', 'cancelled') NOT NULL DEFAULT 'pending';

ALTER TABLE orders
  MODIFY COLUMN payment_method ENUM('online', 'pickup', 'bank_transfer') NOT NULL DEFAULT 'online';

ALTER TABLE orders
  MODIFY COLUMN payment_status ENUM('unpaid', 'pending', 'pending_verification', 'paid', 'failed', 'refunded') NOT NULL DEFAULT 'unpaid';

ALTER TABLE orders
  ADD COLUMN payment_verified_by INT UNSIGNED NULL AFTER reviewed_at;

ALTER TABLE orders
  ADD COLUMN payment_verified_at DATETIME NULL AFTER payment_verified_by;

ALTER TABLE orders
  ADD COLUMN delivery_courier_name VARCHAR(120) NULL AFTER delivery_note;

ALTER TABLE orders
  ADD COLUMN delivery_courier_phone VARCHAR(40) NULL AFTER delivery_courier_name;

ALTER TABLE orders
  ADD COLUMN delivered_at DATETIME NULL AFTER delivery_courier_phone;

ALTER TABLE orders
  ADD COLUMN delivery_updated_by INT UNSIGNED NULL AFTER delivered_at;

ALTER TABLE orders
  ADD KEY idx_orders_payment_method (payment_method);

ALTER TABLE orders
  ADD CONSTRAINT fk_orders_payment_verifier
    FOREIGN KEY (payment_verified_by) REFERENCES users (id) ON DELETE SET NULL;

ALTER TABLE orders
  ADD CONSTRAINT fk_orders_delivery_user
    FOREIGN KEY (delivery_updated_by) REFERENCES users (id) ON DELETE SET NULL;

-- One row for each bank transfer reference a customer submits with proof.
-- A customer upload never marks an order paid. Only a verified row, checked
-- by staff with orders.review or by an authorised bank integration, does.
CREATE TABLE IF NOT EXISTS order_payment_proofs (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id INT UNSIGNED NOT NULL,
  customer_id INT UNSIGNED NOT NULL,
  bank_reference VARCHAR(100) NOT NULL,
  amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  file_path VARCHAR(255) NULL,
  original_name VARCHAR(255) NULL,
  mime_type VARCHAR(80) NULL,
  file_size INT UNSIGNED NULL,
  status ENUM('submitted', 'verified', 'rejected') NOT NULL DEFAULT 'submitted',
  staff_note VARCHAR(500) NULL,
  verified_by INT UNSIGNED NULL,
  verified_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_order_proofs_order_ref (order_id, bank_reference),
  KEY idx_order_proofs_reference (bank_reference),
  KEY idx_order_proofs_order (order_id),
  KEY idx_order_proofs_status (status),
  CONSTRAINT fk_order_proofs_order
    FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE,
  CONSTRAINT fk_order_proofs_customer
    FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE RESTRICT,
  CONSTRAINT fk_order_proofs_verifier
    FOREIGN KEY (verified_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT chk_order_proofs_amount CHECK (amount >= 0)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;
