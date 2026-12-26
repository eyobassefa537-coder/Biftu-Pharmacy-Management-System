# Database guide

MySQL 8.0, database `biftu_pharmacy` (tests use `biftu_pharmacy_test`).

## Migrations

The runner is `backend/database/migrate.js`. It records each file in
`schema_migrations` with a checksum. A file that changed after it was applied
stops the runner; changes always go into a new numbered file.

| File | What it adds |
| --- | --- |
| 001_initial_schema.sql | every base table |
| 002_roles_and_permissions.sql | 4 roles, 22 permissions and the matrix |
| 003_pharmacy_settings.sql | the single settings row |
| 004_medicine_code_and_sale_key.sql | medicine code, one checkout reference |
| 005_returns_and_refunds.sql | return reference, refund ledger, `returns.view` |
| 006_integrity_keys_and_checks.sql | unique keys and check constraints |
| 007_security_hardening.sql | lockout, 2FA, recovery codes, idle timeout |
| 008_medicine_images.sql | medicine image column |
| 009_vat_tin_analytics.sql | VAT and TIN settings, VAT on sales, purchase payment |

Run:

```bash
cd backend
npm run db:migrate
npm run db:status
```

## Main tables

| Table | Purpose |
| --- | --- |
| `users`, `roles`, `permissions`, `role_permissions` | staff accounts and access |
| `customers` | portal accounts (no link to staff) |
| `medicines`, `categories`, `manufacturers` | catalogue |
| `medicine_batches` | stock per batch with expiry and cost |
| `stock_movements` | every stock change with a reason and a user |
| `suppliers`, `purchases`, `purchase_items` | buying and receiving |
| `sales`, `sale_items`, `payments` | selling and money taken |
| `returns`, `return_items`, `refunds` | money given back |
| `pharmacy_settings` | one row: shop facts, VAT, TIN, receipt text |
| `audit_logs`, `login_activity` | who did what, and every sign-in try |
| `sessions`, `customer_sessions` | server-side sessions, separate scopes |

## Rules the database enforces

- Foreign keys protect every reference. A medicine with stock cannot be
  deleted.
- `sales.client_reference` is unique, so one checkout is saved once.
- A sale total cannot be negative, and a discount cannot be larger than the
  subtotal.
- A sale item quantity is greater than zero.
- A refund amount is zero or more.
- The settings table has one row only (`id = 1`).
- A batch number is unique per medicine. The same number with a different
  expiry date is refused.

## Money and VAT

- Prices are `DECIMAL(12,2)`. No floating point is used for money.
- Each sale stores `vat_rate` and `vat_amount` at the time of the sale.
  Changing the settings later does not change an old receipt.
- The selling price includes VAT. `vat_amount` is the part inside the total.
- VAT collected is not revenue for the pharmacy and is never part of profit.
- Profit = revenue net of refunds - VAT - cost of goods sold, where cost goes
  down again when a returned item was put back on the shelf.

## Business date

Reports use `DATE(created_at)`, which is the MySQL server date. Set the
computer and MySQL to the pharmacy's local time (Ethiopia, UTC+3) so "today"
means the same thing in the shop and in the report.

## Test data

`tests/helpers/db.js` truncates only the mutable tables in
`biftu_pharmacy_test`. It never touches `biftu_pharmacy` and it restores the
settings row to a fresh-install state after every test.

Demo medicines have codes that start with `DEMO-`. They are test data.

## Backup

See `docs/BACKUP_AND_RECOVERY_GUIDE.md`.
