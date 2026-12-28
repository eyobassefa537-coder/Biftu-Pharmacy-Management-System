-- Biftu Pharmacy Management System
-- Migration 014: delivery or pickup choice on customer orders
--
-- Additive only. Existing orders keep the old behaviour and are marked as
-- delivery. A pickup order pays no delivery fee. The fee is still calculated
-- on the server from the settings row only.
--
-- The column and its index are added separately for TiDB.

ALTER TABLE orders
  ADD COLUMN fulfillment ENUM('delivery', 'pickup') NOT NULL DEFAULT 'delivery' AFTER payment_method;

ALTER TABLE orders
  ADD KEY idx_orders_fulfillment (fulfillment);
