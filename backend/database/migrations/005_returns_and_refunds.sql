-- Biftu Pharmacy Management System
-- Migration 005: sales returns and refunds
--
-- The tables `returns` and `return_items` come from migration 001. This
-- migration adds what a safe return needs:
--   client_reference: one stable value per return form. The unique key stops
--                     a second submit from refunding and restocking twice.
--   refund_reference: the mobile-money or bank reference of the refund.
--   refunds:          one money row per refund, kept apart from the sale
--                     payment so the payment history stays correct.
ALTER TABLE returns
  ADD COLUMN client_reference VARCHAR(64) NULL AFTER return_no;

ALTER TABLE returns
  ADD COLUMN refund_reference VARCHAR(80) NULL AFTER refund_method;

ALTER TABLE returns
  ADD UNIQUE KEY uq_returns_client_reference (client_reference);


CREATE TABLE IF NOT EXISTS refunds (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  return_id INT UNSIGNED NOT NULL,
  sale_id INT UNSIGNED NOT NULL,
  method ENUM('cash', 'telebirr', 'cbe_birr', 'bank_transfer', 'card', 'none') NOT NULL DEFAULT 'cash',
  amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  reference VARCHAR(80) NULL,
  refunded_by INT UNSIGNED NULL,
  refunded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_refunds_return (return_id),
  KEY idx_refunds_sale (sale_id),
  KEY idx_refunds_date (refunded_at),
  CONSTRAINT fk_refunds_return
    FOREIGN KEY (return_id) REFERENCES returns (id) ON DELETE CASCADE,
  CONSTRAINT fk_refunds_sale
    FOREIGN KEY (sale_id) REFERENCES sales (id) ON DELETE RESTRICT,
  CONSTRAINT fk_refunds_user
    FOREIGN KEY (refunded_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT chk_refunds_amount CHECK (amount >= 0)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

-- A cashier may look at return history, but only an authorized role can
-- make a refund. The create route needs returns.manage.
INSERT IGNORE INTO permissions (code, label) VALUES
  ('returns.view', 'View sales returns and refunds');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code = 'returns.view'
WHERE r.name IN ('owner', 'pharmacist', 'cashier');
