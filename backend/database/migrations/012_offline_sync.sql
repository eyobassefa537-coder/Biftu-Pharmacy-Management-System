-- Biftu Pharmacy Management System
-- Migration 012: idempotency key for offline stock operations
--
-- Additive only. A stock-in or stock adjustment made offline carries one
-- client_reference. A retry of the same change finds the first movement and
-- changes nothing again. NULL is allowed for older rows and online actions.
--
-- The column and its unique key are added separately for TiDB.

ALTER TABLE stock_movements
  ADD COLUMN client_reference VARCHAR(64) NULL AFTER reference_id;

ALTER TABLE stock_movements
  ADD UNIQUE KEY uq_stock_client_ref (client_reference);
