-- Biftu Pharmacy Management System
-- Migration 013: delivery fee settings for customer checkout
--
-- Additive only. The defaults keep the old behaviour: delivery is on, the fee
-- is 0.00 ETB until the owner sets a real fee, there is no free-delivery
-- threshold and there is no minimum order amount.
-- No fee is hardcoded in the application; every fee comes from this row.

ALTER TABLE pharmacy_settings
  ADD COLUMN delivery_enabled TINYINT(1) NOT NULL DEFAULT 1 AFTER bank_transfer_instructions,
  ADD COLUMN delivery_fee DECIMAL(12, 2) NOT NULL DEFAULT 0.00 AFTER delivery_enabled,
  ADD COLUMN free_delivery_threshold DECIMAL(12, 2) NULL AFTER delivery_fee,
  ADD COLUMN min_order_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00 AFTER free_delivery_threshold,
  ADD CONSTRAINT chk_settings_delivery_fee CHECK (delivery_fee >= 0),
  ADD CONSTRAINT chk_settings_free_delivery CHECK (free_delivery_threshold IS NULL OR free_delivery_threshold >= 0),
  ADD CONSTRAINT chk_settings_min_order CHECK (min_order_amount >= 0);
