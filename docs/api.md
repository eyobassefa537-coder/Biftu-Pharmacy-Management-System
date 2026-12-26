# Biftu Pharmacy System — API Reference

This document describes the HTTP API that the Biftu Pharmacy backend actually
implements. Every endpoint below exists in `backend/routes/` and is reachable on
`http://127.0.0.1:4000`. Endpoints that do not exist are listed in
[Not implemented](#not-implemented).

- Base URL: `http://127.0.0.1:4000`
- Format: JSON, `Content-Type: application/json`
- Money: decimal values in ETB, rounded to 2 places
- Dates: `YYYY-MM-DD` for day fields; timestamps are MySQL `DATETIME`

---

## 1. Authentication and sessions

### 1.1 How authentication works

The system has **two separate sessions** and **two cookies**:

| Session | Cookie | Session table | Who |
| --- | --- | --- | --- |
| Staff | `biftu.sid` | `sessions` | Back-office users (owner, pharmacist, cashier, inventory manager) |
| Customer | `biftu.cust.sid` | `customer_sessions` | Shop customers (online account) |

Both cookies are `HttpOnly`, `SameSite=Lax`, `Secure` in production, and last
8 hours (rolling: each request extends the life). Sessions are stored in the
database, so a restart does not sign people out.

A staff header comment from `app.js`: requests under `/api/customer` never load
the staff session, and all other `/api` routes never load the customer session.
So a staff cookie and a customer cookie can wait in one browser, but a request
only ever acts as one of them.

`POST /api/auth/logout` destroys the session. There is no token, no bearer
header and no API key. The API works with the session cookie only.

### 1.2 Authorization model

- The session holds **only the user id**. The account row, the `is_active`
  flag, the role and `must_change_password` are read from the database on
  **every** request. A deactivated account stops working at once.
- A route calls `requirePermission(code)`. The role's permission codes come
  from `role_permissions` and are cached for 60 seconds.
- If `must_change_password` is 1, every protected route answers
  `403 password_change_required` except the profile and password endpoints.
- The frontend hides buttons a role cannot use, but the backend is the real
  gate. A direct request with a cashier cookie gets `403` on a manager route.

Roles and their permissions (from migration `002` and `005`):

| Permission | Owner | Pharmacist | Cashier | Inventory manager |
| --- | :-: | :-: | :-: | :-: |
| `medicines.view` | ✔ | ✔ | ✔ | ✔ |
| `medicines.manage` | ✔ | ✔ | – | ✔ |
| `categories.manage` | ✔ | ✔ | – | ✔ |
| `manufacturers.manage` | ✔ | ✔ | – | ✔ |
| `suppliers.view` | ✔ | ✔ | – | ✔ |
| `suppliers.manage` | ✔ | – | – | ✔ |
| `purchases.view` | ✔ | ✔ | – | ✔ |
| `purchases.manage` | ✔ | – | – | ✔ |
| `inventory.view` | ✔ | ✔ | – | ✔ |
| `inventory.adjust` | ✔ | ✔ | – | ✔ |
| `sales.create` | ✔ | ✔ | ✔ | – |
| `sales.view` | ✔ | ✔ | ✔ | – |
| `sales.cancel` | ✔ | ✔ | – | – |
| `returns.view` | ✔ | ✔ | ✔ | – |
| `returns.manage` | ✔ | ✔ | – | – |
| `reports.view` | ✔ | ✔ | – | ✔ |
| `reports.finance` | ✔ | ✔ | – | – |
| `customers.view` | ✔ | ✔ | – | – |
| `orders.review` | ✔ | ✔ | – | – |
| `users.manage` | ✔ | – | – | – |
| `settings.manage` | ✔ | – | – | – |
| `audit.view` | ✔ | – | – | – |
| `notifications.view` | ✔ | ✔ | ✔ | ✔ |

Some permissions (`customers.view`, `orders.review`, `users.manage`,
`settings.manage`) are declared but have no route yet. See
[Not implemented](#not-implemented).

### 1.3 CSRF guard

Every `POST`, `PUT`, `PATCH` and `DELETE` under `/api` must be same-origin:

- the `Origin` header must equal the host of the request, **or**
- `Sec-Fetch-Site` must be `same-origin` or `none`.

Otherwise the answer is `403 {"message":"This request came from another site and was blocked."}`.
A request with no `Origin` and no `Sec-Fetch-Site` also gets `403`. The browser
app sends the header automatically. A script or curl must send
`Origin: http://127.0.0.1:4000`.

### 1.4 Error format

| Status | Meaning | Body |
| --- | --- | --- |
| 400 | Bad business input (e.g. wrong current password, zero adjustment) | `{ "message": "...", "code": "..." }` |
| 401 | No session, ended session, wrong login | `{ "message": "...", "code": "..." }` |
| 403 | Missing permission, first-login password block, CSRF | `{ "message": "...", "code": "..." }` |
| 404 | Record or route not found | `{ "message": "...", "code": "not_found" }` |
| 409 | Stock problem, duplicate expiry batch, duplicate key | `{ "message": "...", "code": "..." }` |
| 422 | Field validation | `{ "message": "Please check the information you entered.", "errors": [{ "field": "name", "message": "..." }] }` |
| 429 | Too many failed logins | `{ "message": "Too many failed attempts..." }` |
| 500 | Unexpected server error | `{ "message": "Something went wrong on the server. Try again." }` |
| 503 | Database down, or no answer in 10 seconds | `{ "message": "The database is not available. Try again." }` |

Common `code` values: `bad_request`, `not_found`, `insufficient_stock`,
`batch_expiry_conflict`, `password_change_required`, `wrong_password`,
`weak_password`, `same_password`, `duplicate_reference`.

### 1.5 Pagination, filtering and search

List endpoints return:

```json
{ "data": [], "total": 0, "page": 1, "limit": 20, "pages": 1 }
```

- `page` starts at 1.
- `limit` is clamped between 1 and the endpoint maximum (see each endpoint).
- A page above the last page moves to the last page, so a list never shows an
  empty page.
- Free-text search (`q`) escapes `\`, `%` and `_`. A search for `%` finds rows
  that contain a real percent sign, not every row. Every value is a bind
  parameter; no user text is put into SQL.
- Sort and filter values are fixed lists; an unknown value falls back to the
  default.

---

## 2. Endpoint index

| # | Method | Path | Permission | Purpose |
| --- | --- | --- | --- | --- |
| 1 | GET | `/api/health` | public | Server and database health |
| 2 | POST | `/api/auth/login` | public | Staff sign-in |
| 3 | POST | `/api/auth/logout` | public | Staff sign-out |
| 4 | GET | `/api/auth/me` | staff | Current staff user and permissions |
| 5 | PUT | `/api/auth/password` | staff | Change own password |
| 6 | GET | `/api/auth/activity` | `audit.view` | Recent login activity |
| 7 | POST | `/api/customer/auth/register` | public | Customer sign-up |
| 8 | POST | `/api/customer/auth/login` | public | Customer sign-in |
| 9 | POST | `/api/customer/auth/logout` | public | Customer sign-out |
| 10 | GET | `/api/customer/auth/me` | customer | Customer profile |
| 11 | GET | `/api/medicines` | `medicines.view` | List and search medicines |
| 12 | GET | `/api/medicines/:id` | `medicines.view` | One medicine with batches |
| 13 | POST | `/api/medicines` | `medicines.manage` | Add a medicine |
| 14 | PUT | `/api/medicines/:id` | `medicines.manage` | Edit a medicine |
| 15 | PATCH | `/api/medicines/:id/status` | `medicines.manage` | Enable or disable a medicine |
| 16 | GET | `/api/medicines/meta/categories` | `medicines.view` | List categories |
| 17 | POST | `/api/medicines/meta/categories` | `categories.manage` | Add or edit a category |
| 18 | GET | `/api/medicines/meta/manufacturers` | `medicines.view` | List manufacturers |
| 19 | POST | `/api/medicines/meta/manufacturers` | `manufacturers.manage` | Add or edit a manufacturer |
| 20 | GET | `/api/inventory/movements` | `inventory.view` | Stock movement ledger |
| 21 | GET | `/api/inventory/alerts` | `inventory.view` | Low stock, out of stock, expiry alerts |
| 22 | GET | `/api/inventory/valuation` | `reports.finance` | Stock value by category |
| 23 | POST | `/api/inventory/stock-in` | `inventory.adjust` | Receive stock without a purchase |
| 24 | POST | `/api/inventory/adjust` | `inventory.adjust` | Manual correction with a reason |
| 25 | GET | `/api/sales` | `sales.view` | List sales with period summary |
| 26 | GET | `/api/sales/:id` | `sales.view` | One sale with items and payments |
| 27 | POST | `/api/sales` | `sales.create` | Complete a sale and deduct stock |
| 28 | POST | `/api/sales/:id/cancel` | `sales.cancel` | Cancel a sale and put stock back |
| 29 | GET | `/api/returns` | `returns.view` | List returns |
| 30 | GET | `/api/returns/:id` | `returns.view` | One return with items and refunds |
| 31 | GET | `/api/returns/sale/:saleId` | `returns.view` | Returnable lines of a sale |
| 32 | POST | `/api/returns` | `returns.manage` | Record a return and refund |
| 33 | GET | `/api/suppliers` | `suppliers.view` | List and search suppliers |
| 34 | GET | `/api/suppliers/:id` | `suppliers.view` | One supplier |
| 35 | POST | `/api/suppliers` | `suppliers.manage` | Add a supplier |
| 36 | PUT | `/api/suppliers/:id` | `suppliers.manage` | Edit a supplier |
| 37 | GET | `/api/purchases` | `purchases.view` | List purchases |
| 38 | GET | `/api/purchases/:id` | `purchases.view` | One purchase with items |
| 39 | POST | `/api/purchases` | `purchases.manage` | Receive a purchase and add stock |
| 40 | GET | `/api/reports/dashboard` | `reports.view` or `sales.view` | Dashboard summary |
| 41 | GET | `/api/reports/inventory` | `reports.view` | Stock report |
| 42 | GET | `/api/reports/low-stock` | `reports.view` | Low stock list |
| 43 | GET | `/api/reports/out-of-stock` | `reports.view` | Out of stock list |
| 44 | GET | `/api/reports/expired` | `reports.view` | Expired batches |
| 45 | GET | `/api/reports/expiring` | `reports.view` | Batches that expire soon |
| 46 | GET | `/api/reports/stock-movements` | `reports.view` | Movement report |
| 47 | GET | `/api/reports/sales` | `reports.view` | Sales report with daily, weekly, monthly totals |
| 48 | GET | `/api/reports/purchases` | `purchases.view` | Purchase report |
| 49 | GET | `/api/reports/valuation` | `reports.finance` | Stock valuation report |
| 50 | GET | `/api/notifications/alerts` | `notifications.view` | Live staff alerts |
| 51 | GET | `/api/setup/status` | public | Shows if the first owner is still needed |
| 52 | POST | `/api/setup/owner` | public, one time | Creates the first owner |
| 53 | GET | `/api/users` | `users.manage` | List staff accounts |
| 54 | GET | `/api/users/roles` | `users.manage` | List roles |
| 55 | GET | `/api/users/:id` | `users.manage` | One staff account |
| 56 | POST | `/api/users` | `users.manage` | Create a staff account |
| 57 | PUT | `/api/users/:id` | `users.manage` | Edit a staff account |
| 58 | PATCH | `/api/users/:id/status` | `users.manage` | Enable or disable a staff account |
| 59 | POST | `/api/users/:id/reset-password` | `users.manage` | Set a new password |

**59 endpoints** are implemented.

`POST /api/setup/owner` answers `409` when an active owner account already
exists or when the username is taken. It stores a bcrypt hash, gives the account
the `owner` role and writes the audit action `owner.setup`.

---

## 3. Health

### GET `/api/health`

Public. No session.

Response `200`:

```json
{ "status": "ok", "database": true, "time": "2026-12-12T09:00:00.000Z" }
```

Response `503` when the database does not answer:
`{ "status": "database_unavailable", "database": false, "time": "..." }`

---

## 4. Staff authentication — `/api/auth`

### POST `/api/auth/login`

Public. Sets the `biftu.sid` cookie (new session id on every login).

Body:

| Field | Type | Rules |
| --- | --- | --- |
| `username` | string | 3–60 chars, letters, digits, `.`, `_`, `-` |
| `password` | string | 1–100 chars |

```json
{ "username": "admin", "password": "your-password" }
```

Response `200`:

```json
{
  "user": {
    "id": 1, "full_name": "System Administrator", "username": "admin",
    "role": "owner", "role_id": 1, "must_change_password": false
  },
  "dashboard": "/dashboard.html"
}
```

Errors: `401` wrong username or password (same message for both),
`422` invalid fields, `429` 8 failed tries for the same IP and name in 15
minutes. Every try is written to `login_activity`. A closed account gets `401`.

### POST `/api/auth/logout`

Public (works with or without a session). Destroys the session and clears the
cookie. Response `204` with no body.

### GET `/api/auth/me`

Staff session. Allowed while `must_change_password` is 1.

Response `200`:

```json
{
  "user": { "id": 1, "full_name": "System Administrator", "username": "admin",
            "role": "owner", "role_id": 1, "must_change_password": false },
  "permissions": ["medicines.view", "medicines.manage", "..."]
}
```

Errors: `401` no session or closed account.

### PUT `/api/auth/password`

Staff session. Allowed while `must_change_password` is 1.

Body:

| Field | Type | Rules |
| --- | --- | --- |
| `currentPassword` | string | required |
| `newPassword` | string | 8–100 chars, must pass the strength check |

Response `200`: `{ "message": "Password changed.", "user": {...}, "dashboard": "/dashboard.html" }`

Errors: `400` with code `wrong_password`, `weak_password` or `same_password`;
`422` missing or short fields; `401` no session.

### GET `/api/auth/activity`

Permission `audit.view`. Query: `limit` (default 50, 1–200).

```json
{ "data": [ { "id": 12, "actor_type": "user", "actor_id": 1,
              "username_tried": "admin", "success": 1, "ip": "127.0.0.1",
              "user_agent": "Mozilla/5.0 ...", "created_at": "2026-12-12 09:00:00" } ] }
```

Errors: `401`, `403`.

---

## 5. Customer authentication — `/api/customer/auth`

Customer sessions are separate from staff sessions. They use the
`biftu.cust.sid` cookie.

### POST `/api/customer/auth/register`

Public. Creates a customer account only. It does **not** sign the customer in.

| Field | Type | Rules |
| --- | --- | --- |
| `full_name` | string | 2–120 chars |
| `phone` | string | required, trimmed |
| `password` | string | 8–100 chars |

Response `201`: `{ "customer": { "id": 3, "full_name": "...", "phone": "..." } }`

Errors: `409` phone already registered, `422` invalid fields.

### POST `/api/customer/auth/login`

Public. Body `{ "phone": "...", "password": "..." }` (phone 9–20 chars).
Response `200`: `{ "customer": {...} }`. Errors: `401`, `422`, `429`.

### POST `/api/customer/auth/logout`

Public. Response `204`.

### GET `/api/customer/auth/me`

Customer session. Response `200`: `{ "customer": { "id", "full_name", "phone", "email", "address", "is_active" } }`.
Errors: `401` no session or inactive account.

---

## 6. Medicines — `/api/medicines`

### Business rules

- Stock is not a column on a medicine. It is the sum of `quantity_available`
  of the active, not-expired batches.
- A medicine without a `code` gets a unique temporary code `TMP-<random>`, and
  then `MED-0000x`. A code is unique in the database; a repeat gives `409`.
- A medicine with stock or history is **never deleted**. Use
  `PATCH /:id/status` to disable it; a disabled medicine cannot be sold.
- Editing a medicine changes the catalog `selling_price` and `purchase_cost`.
  A purchase does not change catalog prices.
- `image_url` is filled automatically on add and edit. A photo is used only
  when its file name matches the name (or brand), the strength and the dosage
  form, for example `/images/medicines/paracetamol-500-mg-tablet.jpg`.
  Otherwise the app writes a label card for that medicine under
  `/images/medicines/generated/` and stores that address.
- `image_url` may point to a local file only. An address from another site is
  refused with `422`. `POST /api/medicines/images/organize` gives every
  medicine its image in one step.

### GET `/api/medicines`

Permission `medicines.view`.

Query:

| Param | Values | Meaning |
| --- | --- | --- |
| `q` | text | Search name, generic name, brand, code, barcode |
| `brand` | text | Search brand name or name |
| `category` | id or name | Exact category id or name |
| `code` | text | Code contains text |
| `active` | `1`/`0`/`true`/`false` | Active filter |
| `stock` | `low`, `out`, `expired` | Stock filter |
| `sort` | `name`, `code`, `newest`, `stock`, `price` | Default `name` |
| `page` | number | Start 1 |
| `limit` | number | Default 20, max 100 |

Response `200`:

```json
{
  "data": [ { "id": 8, "code": "MED-00008", "name": "Paracetamol 500mg",
              "unit": "Tablet", "selling_price": "10.00", "purchase_cost": "6.00",
              "min_stock_level": 5, "stock_quantity": 42, "expired_quantity": 0,
              "stock_status": "in_stock", "is_active": true, "category_name": "Analgesic",
              "next_expiry": "2027-12-31", "created_at": "...", "updated_at": "..." } ],
  "total": 1, "page": 1, "limit": 20, "pages": 1
}
```

`stock_status` is `out_of_stock`, `low_stock` or `in_stock`.

Errors: `401`, `403`.

### GET `/api/medicines/:id`

Permission `medicines.view`. `id` is a positive integer.

Response `200`: `{ "data": { ...medicine fields..., "batches": [ { "id", "batch_number", "manufacture_date", "expiry_date", "quantity_received", "quantity_available", "purchase_price", "selling_price", "status", "received_at", "days_to_expiry", "supplier_name" } ] } }`

Errors: `404 not_found`, `422` bad id.

### POST `/api/medicines`

Permission `medicines.manage`.

| Field | Type | Rules |
| --- | --- | --- |
| `name` | string | required, 2–150 |
| `code` | string | optional, max 40, unique |
| `generic_name`, `brand_name` | string | optional, max 150 |
| `dosage_form`, `strength` | string | optional, max 40 |
| `unit` | string | optional, max 30 |
| `barcode` | string | optional, max 60 |
| `description` | string | optional, max 500 |
| `image_url` | string | optional, local path under `/images/medicines/`; filled automatically when empty |
| `selling_price` | number | required, ≥ 0 |
| `purchase_cost` | number | optional, ≥ 0 |
| `min_stock_level` | integer | optional, ≥ 0 |
| `category_id`, `manufacturer_id` | integer | optional |
| `prescription_type` | string | `otc`, `prescription`, `controlled` |
| `opening_quantity` | integer | optional, ≥ 0 |
| `expiry_date`, `manufacture_date` | date | optional, ISO 8601 |

`opening_quantity` needs `expiry_date`. Opening stock is written as a batch and
a movement, in one transaction.

```json
{ "name": "Amoxicillin 250mg", "unit": "Capsule", "selling_price": 8,
  "purchase_cost": 5, "min_stock_level": 20, "opening_quantity": 100,
  "expiry_date": "2027-06-30" }
```

Response `201`: `{ "data": { ...medicine... }, "message": "Medicine added." }`

Errors: `409` duplicate code, `422` validation, `403`.

### PUT `/api/medicines/:id`

Permission `medicines.manage`. Same field rules as `POST`.

Response `200`: `{ "data": {...}, "message": "Medicine updated." }`.
Errors: `404`, `409`, `422`.

### PATCH `/api/medicines/:id/status`

Permission `medicines.manage`. Body `{ "is_active": true }` (boolean, required).

Response `200`: `{ "data": {...}, "message": "Medicine enabled." }`.

### GET `/api/medicines/meta/categories`

Permission `medicines.view`. Response `200`:

```json
{ "data": [ { "id": 1, "name": "Antibiotic", "description": null,
              "is_active": 1, "medicine_count": 12 } ] }
```

### POST `/api/medicines/meta/categories`

Permission `categories.manage`. Body: `name` (2–80, required),
`description` (max 255, optional), `is_active` (boolean, optional),
`id` (optional; when given, the category is updated).

Response `201` when created, `200` when updated:
`{ "data": { ...category... }, "message": "Category saved." }`
Errors: `404` unknown id, `422`.

### GET `/api/medicines/meta/manufacturers`

Permission `medicines.view`. Response `200`:
`{ "data": [ { "id", "name", "country", "is_active", "medicine_count" } ] }`

### POST `/api/medicines/meta/manufacturers`

Permission `manufacturers.manage`. Body: `name` (2–150, required), optional
`country`, `is_active`, `id`.

Response `201`/`200`: `{ "data": {...}, "message": "Manufacturer saved." }`

---

## 7. Inventory — `/api/inventory`

### Business rules

- Sale prices come from the catalog price of the medicine. Batches may hold
  their own price, but a sale uses the medicine price.
- Stock is deducted first-expiry-first (oldest expiry first) inside a
  transaction with row locks. Stock can never go below zero.
- The same medicine and batch number is one box. A different expiry date with
  the same batch number is refused with `409 batch_expiry_conflict`; the system
  never overwrites an expiry date.
- Each change writes a `stock_movements` row with the quantity before and
  after, so the history can be checked.

### GET `/api/inventory/movements`

Permission `inventory.view`.

| Param | Meaning |
| --- | --- |
| `medicine_id` | exact id |
| `type` | one of the movement types (`purchase`, `sale`, `return`, `adjustment`, `disposal`, ...) |
| `from`, `to` | day range on `created_at` |
| `q` | medicine name or code |
| `page`, `limit` | default 25, max 200 |

Response `200`:

```json
{ "data": [ { "id": 41, "medicine_id": 8, "medicine_name": "Paracetamol 500mg",
              "medicine_code": "MED-00008", "unit": "Tablet", "batch_id": 12,
              "batch_number": "B-1192", "type": "sale", "quantity_change": -3,
              "quantity_before": 45, "quantity_after": 42, "reason": "Sale RX-...",
              "reference_type": "sale", "reference_id": 90,
              "created_at": "...", "staff_name": "Cashier One",
              "reference_no": "RX-20261212-AB12CD" } ],
  "total": 1, "page": 1, "limit": 25, "pages": 1 }
```

### GET `/api/inventory/alerts`

Permission `inventory.view`. No query.

Response `200`:

```json
{ "expiry_alert_days": 90,
  "counts": { "low_stock": 2, "out_of_stock": 1, "expired": 0, "expiring": 1 },
  "low_stock": [ { "id", "code", "name", "unit", "min_stock_level", "quantity" } ],
  "out_of_stock": [ ...same shape... ],
  "expired": [ { "batch_id", "batch_number", "expiry_date", "quantity_available",
                 "medicine_id", "code", "name", "unit", "days_to_expiry" } ],
  "expiring": [ ...same shape, expiry inside the alert window... ] }
```

Only active, not-expired batches count as stock.

### GET `/api/inventory/valuation`

Permission `reports.finance`. Cost and retail value by category, from active
not-expired batches. Response `200`:

```json
{ "categories": [ { "category_id": 1, "category": "Antibiotic",
                    "medicine_count": 4, "quantity": 210,
                    "cost_value": "1050.00", "retail_value": "1680.00" } ],
  "totals": { "quantity": 210, "cost_value": 1050, "retail_value": 1680 } }
```

### POST `/api/inventory/stock-in`

Permission `inventory.adjust`. For stock that arrives without a purchase
invoice.

| Field | Type | Rules |
| --- | --- | --- |
| `medicine_id` | integer | required |
| `quantity` | integer | required, ≥ 1 |
| `expiry_date` | date | required, ISO 8601 |
| `batch_number` | string | optional, max 60 (default `IN-<timestamp>`) |
| `purchase_price` | number | optional, ≥ 0 (default: catalog cost) |
| `selling_price` | number | optional, ≥ 0 (default: catalog price) |

Same batch number and same expiry adds to that batch. Same batch number and a
different expiry returns `409 batch_expiry_conflict`, and the old expiry is
left as it is.

Response `201`:

```json
{ "data": { "medicine_id": 8, "medicine_name": "Paracetamol 500mg",
            "batch_id": 15, "quantity": 20, "previous_stock": 42,
            "remaining_stock": 62, "stock_status": "in_stock" },
  "message": "Stock added." }
```

Errors: `400`, `404` medicine not found, `409 batch_expiry_conflict`, `422`.

### POST `/api/inventory/adjust`

Permission `inventory.adjust`. Manual correction for a stock count or a
disposal.

| Field | Type | Rules |
| --- | --- | --- |
| `medicine_id` | integer | required |
| `quantity_change` | integer | required, not 0; negative takes stock out |
| `reason` | string | required, 5–255 chars |
| `batch_id` | integer | optional; limits the change to one batch |
| `expiry_date`, `batch_number` | | needed when the change is positive and no batch is given |

A negative change without `batch_id` takes stock from the oldest expiry
batches first. A 1-unit negative change is written as a `disposal` movement.

Response `200`:

```json
{ "data": { "medicine_id": 8, "medicine_name": "Paracetamol 500mg",
            "quantity_change": -2, "previous_stock": 62, "remaining_stock": 60,
            "batch_id": 15, "stock_status": "in_stock" },
  "message": "Stock adjusted." }
```

Errors: `400` (zero change, no reason, no expiry for added stock), `404`,
`409 insufficient_stock` when the change would take stock below zero, `422`.

---

## 8. Sales and payments — `/api/sales`

There is **no separate payment endpoint**. Every payment is written with the
sale, inside the sale transaction. `GET /api/sales/:id` shows the payment rows.

### Business rules

- One stable `client_reference` per checkout. A second submit returns the first
  sale with `200` and `duplicate: true`; stock is deducted once.
- All sale lines run in one transaction. A failure on one line removes the
  whole sale, its items, its payments and its movements.
- Stock is taken from the oldest expiry first, with row locks. Two cashiers
  selling the last box at the same moment: one sale succeeds, the other gets
  `409 insufficient_stock`.
- Money: `subtotal = Σ(unit_price × quantity)`, `discount` is clamped to the
  subtotal, `total = subtotal − discount`. The payment row holds `total`.
- A sale with a return cannot be cancelled. The return already put stock back.
- Cancelling twice is safe: the second call does nothing.

### GET `/api/sales`

Permission `sales.view`.

| Param | Meaning |
| --- | --- |
| `from`, `to` | day range on `created_at` |
| `status` | `completed`, `cancelled`, `returned`, `pending_review` |
| `q` | receipt number or staff name |
| `page`, `limit` | default 20, max 100 |

Response `200`:

```json
{
  "data": [ { "id": 90, "receipt_no": "RX-20261212-AB12CD", "status": "completed",
              "payment_status": "paid", "subtotal": "30.00", "discount": "0.00",
              "total": "30.00", "created_at": "...", "staff_name": "Cashier One",
              "line_count": 2 } ],
  "total": 1, "page": 1, "limit": 20, "pages": 1,
  "summary": { "sale_count": 1, "gross_total": 30,
               "refund_total": 0, "total_sales": 30 }
}
```

`total_sales` is money kept: gross minus refunds.

### GET `/api/sales/:id`

Permission `sales.view`. Response `200`:

```json
{ "data": { "id": 90, "receipt_no": "...", "client_reference": "...",
            "channel": "counter", "status": "completed", "payment_status": "paid",
            "subtotal": "30.00", "discount": "0.00", "total": "30.00",
            "note": null, "created_at": "...", "cancelled_at": null,
            "cancel_reason": null, "staff_name": "Cashier One",
            "items": [ { "id": 200, "medicine_id": 8, "batch_id": 12,
                         "medicine_name": "Paracetamol 500mg", "unit": "Tablet",
                         "unit_price": "10.00", "quantity": 3, "subtotal": "30.00",
                         "batch_number": "B-1192" } ],
            "payments": [ { "method": "cash", "amount": "30.00",
                            "reference": null, "paid_at": "..." } ] } }
```

Errors: `404 not_found`, `422`.

### POST `/api/sales`

Permission `sales.create`.

| Field | Type | Rules |
| --- | --- | --- |
| `items` | array | at least 1 |
| `items[].medicine_id` | integer | required, ≥ 1 |
| `items[].quantity` | integer | required, 1–100000 |
| `client_reference` | string | required, 8–64 chars |
| `discount` | number | optional, ≥ 0, clamped to the subtotal |
| `payment_method` | string | optional: `cash`, `telebirr`, `cbe_birr`, `bank_transfer`, `card`; default `cash` |
| `note` | string | optional |

```json
{ "client_reference": "sale-3f7a91c2",
  "items": [ { "medicine_id": 8, "quantity": 3 } ],
  "payment_method": "cash", "discount": 0 }
```

Response `201` (or `200` for a duplicate):

```json
{ "data": { ...sale with items and payments... },
  "stock_updates": [ { "medicine_id": 8, "code": "MED-00008",
                       "name": "Paracetamol 500mg", "unit": "Tablet",
                       "quantity_sold": 3, "previous_stock": 45,
                       "remaining_stock": 42, "min_stock_level": 5 } ],
  "low_stock_alerts": [ { "id": 8, "name": "Paracetamol 500mg", "quantity": 4 } ],
  "duplicate": false,
  "message": "Sale completed." }
```

Errors: `400` medicine missing or inactive, `409 insufficient_stock`,
`422` validation, `403`, `401`.

### POST `/api/sales/:id/cancel`

Permission `sales.cancel`. Body: `reason` (optional, max 255).

Puts every item back to its batch and writes movements. Cancelled sales are
left out of report totals. Response `200`:

```json
{ "data": { ...cancelled sale... }, "message": "Sale cancelled. Stock is back." }
```

Errors: `404`, `409` when the sale has a return.

---

## 9. Returns and refunds — `/api/returns`

### Business rules

- One stable `client_reference` per return form. A second submit returns the
  first return with `200` and `duplicate: true`; the refund is paid once.
- Each returned unit is refunded at the unit price of the sale line, with the
  sale discount shared in proportion, rounded to 2 places. The refund ledger is
  the only source for report refunds, so one refund is never counted twice.
- The condition decides the stock: `sellable` goes back to its batch;
  `quarantine` (**the default**) and `damaged` do not go back to sellable
  stock.
- `refund_method` defaults to `cash`. With `none`, the return is recorded with
  a refund amount of 0.
- A line cannot be returned twice beyond the sold quantity.

### GET `/api/returns`

Permission `returns.view`. Query: `q` (return number or receipt number),
`from`, `to`, `page`, `limit` (default 20, max 100).

```json
{ "data": [ { "id": 4, "return_no": "RT-20261212-77AA10", "sale_id": 90,
              "receipt_no": "RX-20261212-AB12CD", "reason": "One box came back",
              "status": "completed", "refund_amount": "11.67",
              "refund_method": "cash", "created_at": "...",
              "staff_name": "Owner", "line_count": 1, "quantity": 1 } ],
  "total": 1, "page": 1, "limit": 20, "pages": 1 }
```

### GET `/api/returns/:id`

Permission `returns.view`.

```json
{ "data": { "id": 4, "return_no": "...", "client_reference": "...", "sale_id": 90,
            "reason": "...", "status": "completed", "refund_amount": "11.67",
            "refund_method": "cash", "refund_reference": null, "created_at": "...",
            "receipt_no": "...", "sale_total": "35.00", "sale_status": "completed",
            "created_by_name": "...", "approved_by_name": null,
            "items": [ { "id": 9, "sale_item_id": 200, "medicine_id": 8,
                         "batch_id": 12, "quantity": 1, "unit_price": "12.50",
                         "item_condition": "sellable", "restocked": 1,
                         "medicine_name": "Paracetamol 500mg", "unit": "Tablet",
                         "batch_number": "B-1192", "expiry_date": "2027-12-31" } ],
            "refunds": [ { "method": "cash", "amount": "11.67",
                           "reference": null, "refunded_at": "..." } ] } }
```

### GET `/api/returns/sale/:saleId`

Permission `returns.view`. Shows the sale, its lines, how many units are still
returnable, and earlier returns. Response `200`:

```json
{ "data": {
    "sale": { "id": 90, "receipt_no": "...", "status": "completed",
              "payment_status": "paid", "subtotal": "37.50", "discount": "2.50",
              "total": "35.00", "created_at": "...", "staff_name": "Cashier One",
              "refunded_amount": 0, "refund_factor": 0.9333, "can_refund": true },
    "items": [ { "id": 200, "medicine_id": 8, "batch_id": 12,
                 "medicine_name": "Paracetamol 500mg", "unit": "Tablet",
                 "unit_price": "12.50", "quantity": 3, "subtotal": "37.50",
                 "batch_number": "B-1192", "expiry_date": "2027-12-31",
                 "can_restock": true, "returned_quantity": 0,
                 "remaining_quantity": 3, "refund_value": 35 } ],
    "returns": [ { "id": 4, "return_no": "...", "refund_amount": "11.67",
                   "refund_method": "cash", "status": "completed",
                   "created_at": "..." } ] } }
```

Errors: `404`.

### POST `/api/returns`

Permission `returns.manage`.

| Field | Type | Rules |
| --- | --- | --- |
| `sale_id` | integer | required |
| `client_reference` | string | required, 8–64 chars |
| `reason` | string | required, 5–255 chars |
| `items` | array | at least 1 |
| `items[].sale_item_id` | integer | required, must belong to the sale |
| `items[].quantity` | integer | 1–100000, not more than sold minus already returned |
| `items[].condition` | string | optional: `sellable`, `quarantine` (default), `damaged` |
| `refund_method` | string | optional: `cash`, `telebirr`, `cbe_birr`, `bank_transfer`, `card`, `none` |
| `refund_reference` | string | optional, max 80 |

```json
{ "sale_id": 90, "client_reference": "return-8cc10f2a",
  "reason": "Customer brought one box back", "refund_method": "cash",
  "items": [ { "sale_item_id": 200, "quantity": 1, "condition": "sellable" } ] }
```

Response `201` (or `200` for a duplicate):

```json
{ "data": { ...return with items and refunds... },
  "duplicate": false, "sale_fully_returned": false,
  "message": "Return completed. Refund recorded." }
```

Errors: `400` (unknown line, line repeated, quantity not positive), `404` sale
not found, `409` `invalid_sale` (cancelled or unpaid sale), `409`
`invalid_return_quantity` (more than the sold quantity is left), `422`.
A repeated `client_reference` does not error: it returns `200` with
`duplicate: true`.

---

## 10. Suppliers — `/api/suppliers`

### GET `/api/suppliers`

Permission `suppliers.view`. Query: `q` (name, contact person, phone, email),
`active` (`0`/`1`), `page`, `limit` (default 20, max 100).

```json
{ "data": [ { "id": 2, "name": "Jimma Pharma Supply", "contact_person": "Abebe",
              "phone": "0911...", "email": "sales@example.com", "address": "Jimma",
              "business_info": null, "notes": null, "is_active": true,
              "created_at": "...", "purchase_count": 3,
              "purchase_total": "12400.00" } ],
  "total": 1, "page": 1, "limit": 20, "pages": 1 }
```

### GET `/api/suppliers/:id`

Permission `suppliers.view`. Response `200`: `{ "data": {...} }`. Errors: `404`, `422`.

### POST `/api/suppliers`

Permission `suppliers.manage`.

| Field | Type | Rules |
| --- | --- | --- |
| `name` | string | required, 2–150 |
| `phone` | string | optional, max 40 |
| `email` | string | optional, valid email |
| `address` | string | optional, max 255 |
| `contact_person` | string | optional, max 120 |
| `business_info`, `notes` | string | optional |

Response `201`: `{ "data": {...}, "message": "Supplier added." }`. Errors: `422`, `403`.

### PUT `/api/suppliers/:id`

Permission `suppliers.manage`. Same body as `POST`.
Response `200`: `{ "data": {...}, "message": "Supplier updated." }`. Errors: `404`, `422`.

---

## 11. Purchases — `/api/purchases`

### Business rules

- A purchase arrives complete: it adds stock at once and writes a purchase
  order number `PO-YYYYMMDD-XXXXXX`.
- One stable `client_reference` per purchase form (8–64 chars). A second submit
  returns the first purchase with `200` and `duplicate: true`; stock is added
  once.
- All lines run in one transaction. A failure at any line writes nothing: no
  purchase, no items, no batch, no movement.
- The same medicine and batch number with a different expiry date is refused
  with `409 batch_expiry_conflict`. The old expiry is never overwritten.
- A purchase **does not** change the catalog `purchase_cost` or
  `selling_price`. The batch keeps the prices of the invoice. The catalog price
  changes only on the medicine form.

### GET `/api/purchases`

Permission `purchases.view`. Query: `q` (PO number, supplier invoice, supplier
name), `from`, `to` (order date), `supplier_id`, `page`, `limit` (default 20,
max 100).

```json
{ "data": [ { "id": 12, "po_number": "PO-20261212-4A9C1F", "supplier_invoice_no": "INV-8891",
              "status": "received", "order_date": "2026-12-12",
              "received_date": "2026-12-12", "subtotal": "600.00",
              "discount": "0.00", "total": "600.00",
              "supplier_name": "Jimma Pharma Supply",
              "created_by_name": "Inventory Manager", "item_count": 1 } ],
  "total": 1, "page": 1, "limit": 20, "pages": 1,
  "summary": { "purchase_count": 1, "total_cost": "600.00" } }
```

### GET `/api/purchases/:id`

Permission `purchases.view`. Response `200`:

```json
{ "data": { "id": 12, "po_number": "...", "supplier_invoice_no": "INV-8891",
            "status": "received", "order_date": "...", "received_date": "...",
            "subtotal": "600.00", "discount": "0.00", "total": "600.00",
            "notes": null, "created_at": "...", "supplier_id": 2,
            "supplier_name": "Jimma Pharma Supply", "supplier_phone": null,
            "created_by_name": "Inventory Manager",
            "items": [ { "id": 30, "medicine_id": 8,
                         "medicine_name": "Paracetamol 500mg", "medicine_code": "MED-00008",
                         "batch_number": "B-1192", "manufacture_date": null,
                         "expiry_date": "2027-12-31", "quantity_ordered": 100,
                         "quantity_received": 100, "purchase_price": "6.00",
                         "selling_price": "10.00" } ] } }
```

Errors: `404`, `422`.

### POST `/api/purchases`

Permission `purchases.manage`.

| Field | Type | Rules |
| --- | --- | --- |
| `supplier_id` | integer | required |
| `client_reference` | string | required, 8–64 chars |
| `supplier_invoice_no` | string | optional, max 80 |
| `order_date` | date | optional, ISO 8601 (default today) |
| `discount` | number | optional, ≥ 0, clamped to the subtotal |
| `notes` | string | optional, max 500 |
| `items` | array | at least 1 |
| `items[].medicine_id` | integer | required |
| `items[].quantity` | integer | required, ≥ 1 |
| `items[].expiry_date` | date | required, ISO 8601 |
| `items[].batch_number` | string | optional, max 60 (a generated number is used when missing) |
| `items[].purchase_price` | number | optional, ≥ 0 |
| `items[].selling_price` | number | optional, ≥ 0 |
| `items[].manufacture_date` | date | optional |

```json
{ "client_reference": "purchase-7b3d11aa", "supplier_id": 2,
  "supplier_invoice_no": "INV-8891", "order_date": "2026-12-12",
  "items": [ { "medicine_id": 8, "batch_number": "B-1192", "quantity": 100,
               "expiry_date": "2027-12-31", "purchase_price": 6,
               "selling_price": 10 } ] }
```

Response `201` (or `200` for a duplicate):

```json
{ "data": { ...purchase with items... }, "duplicate": false,
  "message": "Purchase saved. Stock is updated." }
```

Errors: `400` (no items, no supplier), `404` supplier not found,
`409 batch_expiry_conflict`, `422`, `403`. The whole purchase is rolled back on
any error.

---

## 12. Reports — `/api/reports`

### GET `/api/reports/dashboard`

Permission `reports.view` or `sales.view`. A role with `reports.view` gets the
full summary; a role with only `sales.view` gets the cashier summary (no month
figure, no cost, no profit).

Full summary `200`:

```json
{ "today": { "sale_count": 4, "gross_total": 320, "refund_total": 11.67, "total": 308.33 },
  "month": { "sale_count": 55, "gross_total": 8100, "refund_total": 120, "total": 7980 },
  "medicines": { "total": 60, "active": 58 },
  "alerts": { "counts": { "low_stock": 2, "out_of_stock": 1, "expired": 0, "expiring": 1 },
              "low_stock": [], "out_of_stock": [], "expiring": [], "expired": [] },
  "recent_sales": [ { "id": 90, "receipt_no": "...", "total": "30.00",
                      "status": "completed", "created_at": "...",
                      "staff_name": "Cashier One", "refund_total": 0 } ] }
```

Cashier summary `200`:

```json
{ "scope": "cashier",
  "today": { "sale_count": 4, "gross_total": 320, "refund_total": 0, "total": 320 },
  "available_medicines": 42,
  "alerts": { "counts": { "low_stock": 2, "out_of_stock": 1 },
              "low_stock": [], "out_of_stock": [] },
  "recent_sales": [ ... ] }
```

`total` in a period is gross sales minus the refunds of the sales of that
period. Cancelled sales are left out on both sides.

### GET `/api/reports/inventory`

Permission `reports.view`. Response `200`: `{ "rows": [ { "id", "code", "name", "generic_name", "unit", "category", "quantity", "min_stock_level", "purchase_cost", "selling_price", "cost_value", "retail_value", "next_expiry" } ], "totals": { "quantity", "cost_value", "retail_value" } }`

### GET `/api/reports/low-stock`, `/out-of-stock`, `/expired`

Permission `reports.view`. Response `200`: `{ "rows": [ ...same rows as `/api/inventory/alerts`... ] }`.

### GET `/api/reports/expiring`

Permission `reports.view`. Response `200`: `{ "rows": [ ...batches inside the alert window... ], "alert_days": 90 }`.

### GET `/api/reports/stock-movements`

Permission `reports.view`. Query: `from`, `to`, `medicine_id`, `type`.
Response `200`:

```json
{ "rows": [ { "id", "created_at", "code", "medicine_name", "type",
              "quantity_change", "quantity_before", "quantity_after", "reason",
              "staff_name", "reference_type", "reference_id" } ],
  "totals": { "in": 120, "out": 40 } }
```

Rows are capped at 5000.

### GET `/api/reports/sales`

Permission `reports.view`. Query: `from`, `to`. Response `200`:

```json
{ "rows": [ { "id", "receipt_no", "created_at", "status", "subtotal", "discount",
              "total", "staff_name", "line_count", "refund_total",
              "gross_total", "net_total" } ],
  "totals": { "sale_count": 4, "cancelled_count": 0, "subtotal": 320,
              "discount": 0, "gross_total": 320, "refund_total": 11.67,
              "net_total": 308.33, "total": 308.33 },
  "daily": [ { "day": "2026-12-12", "sale_count": 4, "gross_total": 320,
               "refund_total": 11.67, "net_total": 308.33 } ],
  "weekly": [ { "week_no": 202650, "week_start": "2026-12-07",
                "week_end": "2026-12-13", "sale_count": 20,
                "gross_total": 2000, "refund_total": 0, "net_total": 2000 } ],
  "monthly": [ { "month": "2026-12", "sale_count": 55, "gross_total": 8100,
                 "refund_total": 120, "net_total": 7980 } ],
  "best": [ { "medicine_name": "Paracetamol 500mg", "quantity": 120,
              "total": 1200 } ] }
```

Gross is the sum of the sale totals of non-cancelled sales. Refunds come from
the `refunds` ledger. Net is gross minus refunds. Rows are capped at 5000.

### GET `/api/reports/purchases`

Permission `purchases.view`. Query: `from`, `to` (order date).
Response `200`: `{ "rows": [ { "id", "po_number", "supplier_invoice_no", "order_date", "received_date", "total", "supplier_name" } ], "totals": { "count": 3, "total": 12400 } }`

### GET `/api/reports/valuation`

Permission `reports.finance`. Same response as `/api/inventory/valuation`.

---

## 13. Notifications — `/api/notifications`

### GET `/api/notifications/alerts`

Permission `notifications.view`. Same data as `/api/inventory/alerts`: low
stock, out of stock, expired and expiring batches.

Alerts are **computed from live stock**, not stored messages. There is no
read/unread state and no stored notification table.

Errors: `401`, `403`.

---

## 14. Batch and expiry

Batches are managed inside medicines, stock-in, purchases and sales. There is
no separate batch route.

| Task | Endpoint |
| --- | --- |
| See the batches and expiry dates of a medicine | `GET /api/medicines/:id` (`batches` array) |
| Add stock in an existing or new batch | `POST /api/inventory/stock-in` |
| Receive a purchase into a batch | `POST /api/purchases` |
| See expired batches | `GET /api/inventory/alerts` or `GET /api/reports/expired` |
| See batches that expire soon | `GET /api/inventory/alerts` or `GET /api/reports/expiring` |
| Check stock value by batch prices | `GET /api/inventory/valuation` |

Rules:

- `quantity_available` and `quantity_received` are UNSIGNED and have CHECK
  constraints (`>= 0`).
- A batch number is unique per medicine. A different expiry date is a
  conflict, not an update.
- A sale never takes stock from an expired batch.

---

## 15. Settings and staff

- **Settings:** the table `pharmacy_settings` exists (one row: name, address,
  currency, `expiry_alert_days`, receipt footer), and `expiry_alert_days`
  drives the expiry alerts. There is **no settings HTTP endpoint** yet; the
  value is changed in the database.
- **Staff:** staff accounts are managed with `/api/users` under `users.manage`.
  The server blocks self-demotion, self-disable and the demotion or disable of
  the last active owner.
- `settings.manage` exists as a permission code for the next phase.

---

## 16. Not implemented

These are **not** endpoints. Do not call them.

| Wanted endpoint | State | Where the function lives today |
| --- | --- | --- |
| `GET/POST/PUT/DELETE /api/medicines/categories` | Not implemented as its own resource | `GET/POST /api/medicines/meta/categories` (no delete) |
| `DELETE /api/categories/:id` | Not implemented | Disable with `is_active` |
| `GET/POST /api/manufacturers` | Not implemented | `GET/POST /api/medicines/meta/manufacturers` |
| `GET /api/payments` | Not implemented | Payments are read with `GET /api/sales/:id` |
| `GET/POST /api/batches`, `PUT /api/batches/:id` | Not implemented | Batches are read with `GET /api/medicines/:id` |
| `GET/PUT /api/settings` | Not implemented | `pharmacy_settings` row in the database |
| `GET /api/customers` | Not implemented | `customers.view` permission is declared only |
| `POST /api/notifications/:id/read` | Not implemented | Alerts are computed, not stored |
| `GET /api/reports/profit` | Not implemented | Cost and retail value are in `/api/reports/valuation` |
| `GET /api/suppliers/:id/payments` | Not implemented | Supplier payment ledger is a next-phase item |
| Any `/api/backup` endpoint | Not implemented | Use a database dump (see `docs/install.md`) |

---

## 17. Business rules summary

1. Stock is the sum of active, not-expired batches. It is never a column that
   a client can write.
2. Stock never goes below zero. Sales lock rows, the database has CHECK
   constraints, and a refused adjustment rolls back.
3. Sales, purchases and returns are idempotent through a required
   `client_reference` with a unique key.
4. Batch expiry dates are never overwritten. A batch number with a different
   expiry is a `409` conflict.
5. A purchase does not change catalog prices. The catalog price is changed on
   the medicine form only.
6. A sale with a return cannot be cancelled.
7. Reports use the `refunds` ledger as the only refund source. Net = gross −
   refunds. One refund is counted once.
8. Every stock change writes a movement with the quantity before and after,
   inside the same transaction.
9. Financial and cost data requires `reports.finance`. A cashier sees a small
   summary only.
10. Passwords are hashed, sessions live in the database, and every state
    change must be same-origin.

---

# Final features (14 December 2026)

## Settings

| Method | Path | Permission | Purpose |
| --- | --- | --- | --- |
| GET | `/api/settings` | `settings.manage` | the single settings row |
| PUT | `/api/settings` | `settings.manage` | save name, address, phone, email, TIN, VAT, receipt text |
| GET | `/api/settings/receipt` | any staff | the shop facts for a receipt |

PUT body: `name`, `address`, `phone`, `email`, `tin`, `vat_registered`,
`vat_rate`, `expiry_alert_days`, `receipt_header`, `receipt_footer`.

- `tin` must have 9 to 15 digits after spaces and dashes are removed,
  otherwise `400 invalid_tin`.
- `vat_registered: true` with `vat_rate: 0` gives `400 missing_vat_rate`.
- `vat_rate` must be 0 to 100.
- The VAT rate is never assumed. A missing rate stops the change.

## Customers (staff view)

| Method | Path | Permission | Purpose |
| --- | --- | --- | --- |
| GET | `/api/customers?q=&active=&page=&limit=` | `customers.view` | list with purchase count and total spent |
| GET | `/api/customers/:id` | `customers.view` | one customer with the last 50 sales; writes `customer.view` to the audit log |

The password hash is never selected.

## Sales analytics

| Method | Path | Permission | Purpose |
| --- | --- | --- | --- |
| GET | `/api/reports/analytics` | `reports.view` | totals, ranked medicines, growth, trend |
| GET | `/api/reports/analytics/medicines/:id` | `reports.view` | the popup: medicine facts, batches, recent sales, daily trend |
| GET | `/api/reports/slow-moving` | `reports.view` | medicines with 1 to 5 units sold in the period |
| GET | `/api/reports/no-sales` | `reports.view` | active medicines with no sale in the period |
| GET | `/api/reports/profit` | `reports.finance` | revenue, VAT, cost and profit per period, plus VAT by rate |

Query: `period=today|week|month|year|custom`, `from`, `to`, `group=day|week|month|year`,
`category_id`, `medicine_id`, `staff_id`, `payment_method`, `q`, `sort`,
`limit=10|20|50|all`, `page`.

Rules:

- `status <> 'cancelled'` only.
- Revenue is net of refunds, spread over the sale lines by value.
- Each sale contributes VAT with the `vat_rate` stored on that sale.
- Profit = revenue − VAT − cost of goods. The cost of a restocked return is
  removed from cost.
- `totals.transactions` is a count of distinct sales, not a sum over lines.

## Notifications

| Method | Path | Permission | Purpose |
| --- | --- | --- | --- |
| GET | `/api/notifications` | `notifications.view` | items, counts and groups |
| GET | `/api/notifications/count` | `notifications.view` | counts only, for the bell |
| GET | `/api/notifications/alerts` | `notifications.view` | the stock-only shape used by the dashboard |

## Purchases: draft, receive and payment

| Method | Path | Permission | Purpose |
| --- | --- | --- | --- |
| POST | `/api/purchases` | `purchases.manage` | `status: "draft"` saves paper only; no status or `"received"` adds stock now |
| POST | `/api/purchases/:id/receive` | `purchases.manage` | add the goods once; a second call changes nothing |
| PUT | `/api/purchases/:id/payment` | `purchases.manage` | `paid_amount`, `payment_method`; sets unpaid, partial or paid |

## Sales VAT and note

`POST /api/sales` accepts `note` (maximum 500 characters; a longer note is
`422`). The response adds `vat_rate`, `vat_amount` and `subtotal_excl_vat`.

## Online orders and delivery

Customer routes use the customer session (`requireCustomer`).

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/customer/orders/payment-config` | is online payment configured, and in test or live mode |
| POST | `/api/customer/orders` | place an order: items, delivery address, payment method, `client_reference` |
| GET | `/api/customer/orders?page=&limit=` | the customer's own orders with items |
| GET | `/api/customer/orders/:id` | one own order; another customer gets `404` |
| POST | `/api/customer/orders/:id/cancel` | cancel a pending unpaid order |
| POST | `/api/customer/orders/:id/pay` | start a Chapa payment; returns `checkout_url` or `503 payment_not_configured` |
| POST | `/api/customer/orders/:id/verify-payment` | check the payment with Chapa and mark the order paid |

`POST /api/customer/orders` needs `delivery_name`, `delivery_phone`,
`delivery_city`, `delivery_area`, `delivery_address` (required) and
`delivery_note` (optional). The server reads prices, VAT and stock from the
database. An order starts as `pending` and `unpaid`. Stock is not taken at
this step. A repeat of `client_reference` returns the first order with `200`.

Staff routes use `orders.review` (owner and pharmacist).

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/orders?status=&payment_status=&q=&page=&limit=` | list with pending and approved counts |
| GET | `/api/orders/:id` | order with items, delivery address, history and payments |
| PATCH | `/api/orders/:id/status` | body `action`: `approve`, `reject`, `deliver`, `cancel`; optional `note` |

Rules: `approve` checks stock again and takes it from the batches, writing
stock movements with `reference_type = 'order'`. `cancel` after approval puts
the stock back. `deliver` needs an approved order. A paid online order cannot
be rejected or cancelled by staff. Statuses: `pending`, `approved`,
`rejected`, `cancelled`, `delivered`.

The public webhook is `POST /api/payments/chapa/webhook`. It is mounted before
the same-origin guard because Chapa calls it from another computer. It never
trusts the body: the server verifies the transaction with Chapa using
`CHAPA_SECRET_KEY` and marks the order paid only when the provider reports
success and the amount matches.

Environment: `CHAPA_SECRET_KEY` (empty turns online payment off with
`503 payment_not_configured`; test keys start with `CHASECK_TEST`),
`APP_BASE_URL` (public address for the callback and return link).

## Authentication limits

`POST /api/auth/2fa/verify` and `POST /api/auth/2fa/recover` count a failed
try per IP address. After 10 failures in 15 minutes the answer is
`429 too_many_attempts` and the half sign-in is closed.
