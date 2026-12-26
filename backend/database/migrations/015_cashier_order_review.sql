-- Biftu Pharmacy Management System
-- Migration 015: cashier receipt review
--
-- The cashier role receives the existing `orders.review` permission, so an
-- authorized cashier can open Customer orders, view bank transfer receipts,
-- approve or reject the payment with a reason and update the order status.
-- Every order route stays protected by the same permission check on the
-- server. Receipt files stay outside the public folder and are served only
-- through the existing authorised API routes.
--
-- The customer notification table already exists (notifications.customer_id),
-- so no new table is needed.

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code = 'orders.review'
WHERE r.name = 'cashier';
