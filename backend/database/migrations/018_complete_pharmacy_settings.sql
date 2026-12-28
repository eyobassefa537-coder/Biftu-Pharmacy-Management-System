-- Biftu Pharmacy Management System
-- Migration 018: complete pharmacy settings
--
-- Adds the VAT registration number and gives the logo column enough room to
-- store an administrator-uploaded image as a data URL. Existing settings
-- values are not changed and stay empty until the administrator fills them.
--
-- One change per ALTER statement keeps the migration valid on TiDB.

ALTER TABLE pharmacy_settings
  ADD COLUMN vat_number VARCHAR(40) NULL AFTER tin;

ALTER TABLE pharmacy_settings
  MODIFY COLUMN logo_path MEDIUMTEXT NULL;
