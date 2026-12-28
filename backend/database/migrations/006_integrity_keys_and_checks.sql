-- Biftu Pharmacy Management System
-- Migration 006: integrity keys and checks
--
-- client_reference: one stable value per purchase form. The unique key stops
--   a second submit from adding the same stock and invoice twice.
-- Check constraints: stock can never become negative, even if a future code
--   path forgets to test it.
--
-- TiDB checks each clause against the table before the statement runs, so
-- the column and its index are added in separate ALTER statements.

ALTER TABLE purchases
  ADD COLUMN client_reference VARCHAR(64) NULL AFTER po_number;

ALTER TABLE purchases
  ADD UNIQUE KEY uq_purchases_client_reference (client_reference);

ALTER TABLE medicine_batches
  ADD CONSTRAINT chk_batches_available CHECK (quantity_available >= 0);

ALTER TABLE medicine_batches
  ADD CONSTRAINT chk_batches_received CHECK (quantity_received >= 0);
