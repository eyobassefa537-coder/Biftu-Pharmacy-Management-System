-- Biftu Pharmacy Management System
-- Migration 017: permission ID capacity for TiDB AUTO_INCREMENT
--
-- Cause: TiDB allocates AUTO_INCREMENT values in batches (30,000 by default)
-- per server/cache. The next value can jump far above 65,535, which overflows
-- the old SMALLINT UNSIGNED column. Existing permission IDs are kept as-is;
-- only the column width grows to INT UNSIGNED. The foreign key is dropped and
-- recreated because both sides of a foreign key must use the same type.
--
-- One change per ALTER statement keeps the migration valid on TiDB.

ALTER TABLE role_permissions
  DROP FOREIGN KEY fk_role_permissions_permission;

ALTER TABLE permissions
  MODIFY COLUMN id INT UNSIGNED NOT NULL AUTO_INCREMENT;

ALTER TABLE role_permissions
  MODIFY COLUMN permission_id INT UNSIGNED NOT NULL;

ALTER TABLE role_permissions
  ADD CONSTRAINT fk_role_permissions_permission
    FOREIGN KEY (permission_id) REFERENCES permissions (id) ON DELETE CASCADE;
