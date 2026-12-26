# Database — Biftu Pharmacy Management System

This document describes the MySQL database of Biftu Pharmacy. It lists the tables, what each table holds, the relations between tables, and how to run the migrations and the admin seed.

Author: Eyob Assefa

## 1. Overview

- Engine: MySQL 8.0
- Database name: `biftu_pharmacy` (set by `DB_NAME`)
- Character set: `utf8mb4`, collation `utf8mb4_unicode_ci`
- Storage engine: InnoDB, so foreign keys and transactions work
- Money: `DECIMAL(12,2)`, currency ETB
- Dates: `DATE` for expiry and manufacture dates, `DATETIME` for events
- Every table has `created_at`. Most tables also have `updated_at`.

Design rules:

1. No medicine holds one stock number. Stock lives in batches, so expiry data is never lost.
2. Stock never changes without a row in `stock_movements`. Each row records the quantity before and after.
3. A sale line points to the batch it came from. This keeps the First Expired, First Out (FEFO) history.
4. Business history is not deleted. Records are cancelled, returned or set inactive.
5. A password is stored only as a bcrypt hash. Plain passwords are never stored.

## 2. Table list

### Access and people

| Table | What it holds |
| --- | --- |
| `roles` | The 4 fixed roles: `owner`, `pharmacist`, `cashier`, `inventory_manager`. |
| `permissions` | The list of actions a role may do, such as `sales.create` or `users.manage`. |
| `role_permissions` | Which permission belongs to which role. One row per pair. |
| `users` | Staff accounts. Name, username, password hash, role, active flag, last sign-in. |
| `customers` | Customer accounts for the online store. Name, phone, optional email, password hash. |
| `login_activity` | Every sign-in try: staff or customer, success or failure, IP, browser. |

### Catalog

| Table | What it holds |
| --- | --- |
| `categories` | Medicine groups, such as Antibiotic or Analgesic. |
| `manufacturers` | Medicine makers and their country. |
| `suppliers` | Companies that sell stock to the pharmacy. Contact data, notes, active flag. |
| `medicines` | The medicine record: name, generic name, brand, category, maker, dosage form, strength, unit, barcode, prices, minimum stock level, storage note, prescription type, active flag. It holds **no quantity and no expiry date**. |

### Purchases and stock

| Table | What it holds |
| --- | --- |
| `purchases` | A purchase order to one supplier: PO number, supplier invoice, status, dates, totals. |
| `purchase_items` | The lines of a purchase: medicine, batch number, dates, quantity ordered, quantity received, prices. |
| `medicine_batches` | One physical batch: batch number, supplier, purchase, expiry date, quantity received, quantity available, cost and selling price, status. |
| `stock_movements` | The stock ledger. Every change: type (`purchase`, `sale`, `return`, `adjustment`, `disposal`), signed change, quantity before, quantity after, reason, link to the sale or purchase, employee, time. |

### Sales, payments and returns

| Table | What it holds |
| --- | --- |
| `sales` | A sale header: receipt number, channel (POS or online), customer, staff, status, payment status, prescription status, subtotal, discount, total. |
| `sale_items` | The lines of a sale: medicine, **batch used**, name and prices at sale time, quantity, line total. |
| `payments` | Money received for a sale: method, amount, reference, employee, `paid_at` time. A sale may have more than one payment. |
| `returns` | A return request for a sale: return number, reason, status, refund amount and method, who approved it. |
| `return_items` | The returned lines: sale line, medicine, batch, quantity, `item_condition` (`sellable`, `quarantine`, `damaged`), restocked flag. |

### System

| Table | What it holds |
| --- | --- |
| `notifications` | Alerts for staff or one customer: low stock, near expiry, pending order, unusual activity. `customer_id` empty means it is a staff alert. |
| `audit_logs` | Who did what: action, entity, old and new values (JSON), IP, time. |
| `pharmacy_settings` | One row only. Pharmacy name, address, phone, email, TIN, logo, currency, expiry alert days, receipt footer. |
| `sessions` | Staff login sessions, used by `express-mysql-session`. |
| `customer_sessions` | Customer login sessions, in a separate table. |
| `schema_migrations` | Created by the runner. Records each applied migration file and its checksum. |

Total: 22 business tables plus 3 system tables (two session tables and the migration runner table).

## 3. Key relations

```
roles 1 ── N role_permissions N ── 1 permissions
roles 1 ── N users

categories 1 ── N medicines N ── 1 manufacturers

suppliers 1 ── N purchases 1 ── N purchase_items N ── 1 medicines
suppliers 1 ── N medicine_batches
purchases 1 ── N medicine_batches

medicines 1 ── N medicine_batches 1 ── N sale_items
medicines 1 ── N stock_movements
medicine_batches 1 ── N stock_movements

customers 1 ── N sales N ── 1 users (staff)
sales 1 ── N sale_items
sales 1 ── N payments
sales 1 ── N returns 1 ── N return_items
return_items N ── 1 sale_items
```

How the main rules work:

- **Batch stock.** `medicine_batches.quantity_available` goes down on a sale and up on a purchase or a sellable return. A check stops available stock from being higher than the quantity received.
- **FEFO.** When a sale is made, the system takes batches where stock is above zero and expiry is today or later, sorted by expiry date. It locks the rows with `SELECT ... FOR UPDATE` and writes one `sale_items` row and one `stock_movements` row for each batch used.
- **Expired stock.** A batch with `expiry_date` before today is never selected for a sale.
- **Balanced ledger.** `stock_movements` has a check: `quantity_after = quantity_before + quantity_change`. A zero change is rejected.
- **Money checks.** A sale discount cannot be more than the subtotal. A payment must be more than zero. A return line quantity must be more than zero.
- **Soft delete.** Medicines, categories, manufacturers, suppliers and staff use `is_active`. Batches use `status`. Nothing with history is deleted.

Foreign key actions:

| Relation | Rule |
| --- | --- |
| Sale items, purchase items, return items, payments | `ON DELETE CASCADE` from the parent record. |
| Medicine and batch on sale items | `ON DELETE SET NULL`, so history stays readable. |
| Medicine on batches and stock movements | `ON DELETE RESTRICT`, so a medicine with stock cannot vanish. |
| Supplier on purchases | `ON DELETE RESTRICT`. |
| Supplier, purchase, category, maker on related rows | `ON DELETE SET NULL`. |
| Sales on returns | `ON DELETE RESTRICT`. |

## 4. Run the migrations

### Before the first run

1. Install MySQL 8.0 and start the service.
2. Copy `backend/.env.example` to `backend/.env` and set `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD` and `DB_NAME`. Never commit `.env`.
3. Run `bash scripts/setup-all.sh` from the project root. It creates the databases, the app user and the grants as root, then runs the migrations, the seed and the tests. See `docs/install.md` section 4.

### Commands

Run these from the `backend` folder.

```bash
cd backend
npm install          # first time only
npm run db:migrate   # apply all pending migrations
npm run db:status    # show applied and pending files
```

What the runner does:

1. Connects with the `.env` values. Root must create the database first; see `docs/install.md` section 4. The runner also creates it if the user is allowed to.
2. Creates `schema_migrations` if it does not exist.
3. Reads `database/migrations/*.sql` in file-name order.
4. Skips files that are already applied, after it checks their sha256 checksum.
5. Applies each new file, then records its name and checksum.

Current migrations:

| File | Content |
| --- | --- |
| `001_initial_schema.sql` | All tables, keys, indexes and checks. |
| `002_roles_and_permissions.sql` | 4 roles, 22 permissions, the role-permission matrix. |
| `003_pharmacy_settings.sql` | The single settings row for Biftu Pharmacy. |
| `004_medicine_code_and_sale_key.sql` | `medicines.code` unique key; `sales.client_reference` unique key for duplicate-sale protection. |
| `005_returns_and_refunds.sql` | `returns.client_reference` and `returns.refund_reference`; the `refunds` money ledger; the `returns.view` permission. |
| `006_integrity_keys_and_checks.sql` | `purchases.client_reference` unique key for duplicate-purchase protection; CHECK constraints that keep `medicine_batches` quantities at zero or more. |
| `007_security_hardening.sql` | Security hardening columns and keys. |
| `008_medicine_images.sql` | `medicines.image_url` for the medicine photos and label cards. |
| `009_vat_tin_analytics.sql` | VAT/TIN settings, VAT on sales, purchase payment state. |
| `010_online_orders.sql` | `orders`, `order_items`, `order_status_history`, `online_payments`. |
| `011_bank_transfer_and_order_workflow.sql` | Pharmacy bank account fields; `bank_transfer` payment method; `pending_verification` payment state; order stages `preparing`, `ready`, `out_for_delivery`; delivery record fields; `order_payment_proofs` table. |

Rules to keep:

- Never edit a migration that is already applied. The checksum check stops the runner. Add a new migration file instead, with the next number.
- MySQL commits each data definition statement at once, so a failed migration is not rolled back as a whole. If one fails, fix the cause, then check `npm run db:status` and repair the half-applied file by hand if needed.
- `npm run db:setup` is an alias of `npm run db:migrate`.
- `database/legacy/` holds the old prototype files, renamed to `init.js.disabled` and `schema.sql.disabled`. Do not run them. They create the old tables and would block this schema.

## 5. Run the admin seed

After the migrations, create the first owner account:

```bash
cd backend
npm run db:seed
```

The seed:

- Reads `ADMIN_USERNAME`, `ADMIN_PASSWORD` and `ADMIN_FULL_NAME` from `.env`.
- Uses the `owner` role. It stops if the roles table is empty.
- Hashes the password with bcrypt, cost 12.
- Sets `must_change_password = 1`, so the owner must set a new password at first sign-in.
- Does nothing when an active owner already exists.
- Writes one row to `audit_logs` with the action `admin.seed`.
- Creates **no** medicines, suppliers, categories or customers.

There is no default password. When `ADMIN_PASSWORD` is empty the seed creates
nothing and points to `http://127.0.0.1:4000/setup.html`, where the first owner
chooses the name, username and password. The setup route writes the audit action
`owner.setup` and refuses a second owner.

The seed is safe to run again. It adds the account only while no active owner
exists and the username is free.

## 6. Check the result

```sql
USE biftu_pharmacy;

SHOW TABLES;

SELECT filename, applied_at FROM schema_migrations ORDER BY filename;

SELECT COUNT(*) AS roles FROM roles;
SELECT COUNT(*) AS permissions FROM permissions;

SELECT u.id, u.full_name, u.username, r.name AS role, u.is_active
FROM users u JOIN roles r ON r.id = u.role_id;

SELECT id, name, address, currency FROM pharmacy_settings;
```

Expected: 3 applied migrations, 4 roles, 22 permissions, 1 owner account, 1 settings row.
