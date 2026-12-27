-- Biftu Pharmacy Management System
-- Migration 004: medicine code and a key that stops a duplicate sale
--
-- code: a short business code that staff can say on the phone, for example
--       PCM-001. It is different from the barcode.
-- client_reference: the browser makes one value per checkout. The unique key
--       makes a second submit of the same checkout fail at the database, so
--       stock is never deducted twice.

ALTER TABLE medicines
  ADD COLUMN code VARCHAR(40) NULL AFTER id;

ALTER TABLE medicines
  ADD UNIQUE KEY uq_medicines_code (code);

ALTER TABLE sales
  ADD COLUMN client_reference VARCHAR(64) NULL AFTER receipt_no;

ALTER TABLE sales
  ADD UNIQUE KEY uq_sales_client_reference (client_reference);