-- Biftu Pharmacy Management System
-- Migration 009: VAT/TIN settings, VAT on sales, purchase payment state
--
-- Additive only. Existing rows keep their values: VAT is off until an
-- administrator turns it on, so no old receipt changes.
--
--   pharmacy_settings.vat_registered  the pharmacy charges VAT (owner decides)
--   pharmacy_settings.vat_rate        the rate the owner confirmed, in percent
--   pharmacy_settings.receipt_header  text above the receipt items
--   pharmacy_settings.updated_by      who changed the settings last
--   sales.vat_rate / sales.vat_amount the rate and the VAT of that sale
--   purchases.payment_status / paid_amount / payment_method
--                                     what was paid to the supplier so far
--
-- One change per ALTER statement keeps the migration valid on TiDB.

ALTER TABLE pharmacy_settings
  ADD COLUMN vat_registered TINYINT(1) NOT NULL DEFAULT 0 AFTER tin;

ALTER TABLE pharmacy_settings
  ADD COLUMN vat_rate DECIMAL(5, 2) NOT NULL DEFAULT 0.00 AFTER vat_registered;

ALTER TABLE pharmacy_settings
  ADD COLUMN receipt_header VARCHAR(255) NULL AFTER receipt_footer;

ALTER TABLE pharmacy_settings
  ADD COLUMN updated_by INT UNSIGNED NULL AFTER updated_at;

ALTER TABLE pharmacy_settings
  ADD CONSTRAINT chk_settings_vat_rate CHECK (vat_rate >= 0 AND vat_rate <= 100);

ALTER TABLE pharmacy_settings
  ADD CONSTRAINT fk_settings_updated_by
    FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL;

ALTER TABLE sales
  ADD COLUMN vat_rate DECIMAL(5, 2) NOT NULL DEFAULT 0.00 AFTER discount;

ALTER TABLE sales
  ADD COLUMN vat_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00 AFTER vat_rate;

ALTER TABLE purchases
  ADD COLUMN payment_status ENUM('unpaid', 'partial', 'paid') NOT NULL DEFAULT 'unpaid' AFTER total;

ALTER TABLE purchases
  ADD COLUMN paid_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00 AFTER payment_status;

ALTER TABLE purchases
  ADD COLUMN payment_method VARCHAR(30) NULL AFTER paid_amount;
