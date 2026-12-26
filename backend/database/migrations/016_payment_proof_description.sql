-- Biftu Pharmacy Management System
-- Migration 016: optional payment description on bank transfer proofs
--
-- Additive only. Customers may describe a transfer in their own words.
-- The amount and bank reference stay the verified facts; the description
-- is only a note.

ALTER TABLE order_payment_proofs
  ADD COLUMN description VARCHAR(500) NULL AFTER amount;