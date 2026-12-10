-- Biftu Pharmacy Management System
-- Migration 003: the single settings row
--
-- Only confirmed facts are filled in. Phone, email, TIN and logo stay empty
-- until the pharmacy owner supplies the real values.

INSERT IGNORE INTO pharmacy_settings (id, name, address, currency, expiry_alert_days, receipt_footer)
VALUES (1, 'Biftu Pharmacy', 'Jimma, Ethiopia', 'ETB', 90, 'Thank you. Keep medicines out of reach of children.');
