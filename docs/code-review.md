# Biftu Pharmacy System — Code Review

Date: 12 December 2026
Scope: the whole application as it stands in the working tree — backend,
frontend, database, tests and documentation.

The review was a read-through of every route, controller, service, middleware,
frontend view and migration, plus a live route check against
`http://127.0.0.1:4000` and the full automated test suite.

Severity key:

- **Critical** — data loss, money loss, or a bypass of authentication.
- **High** — a serious risk or a missing ability that blocks daily operation.
- **Medium** — a real defect or a gap with a workaround.
- **Low** — polish, clarity or a small inconsistency.

**Result: no critical issue was found.** The findings below are listed in
priority order.

---

## 1. Architecture (good)

- Clear layers: `routes` (paths and validation) → `controllers` (HTTP
  mapping) → `services` (business logic and SQL) → `config`/`utils`.
- Middleware order in `backend/app.js` is fixed and commented. Security
  headers, body limits, health check, 10-second API time limit, CSRF guard,
  sessions, routes, API 404, protected pages, static files, page 404, error
  handler last.
- Money and stock work use one transaction helper (`withTransaction`). Every
  write queries through the transaction connection.
- Soft behaviour everywhere: no route deletes a medicine, supplier, sale or
  purchase.
- The frontend is plain HTML/CSS/JS with one view per file, a small `UI`
  helper, and API calls through `UI.api`. The backend stays the only authority.

## 2. Authentication and session security (good, one high finding)

Verified:

- Passwords use bcrypt (cost 12). A failed login for an unknown name compares
  against a fixed hash, so timing does not reveal if a username exists.
- On login the session id is regenerated (no session fixation), and the session
  keeps the user id only. Account state is re-read from the database on every
  request, so a disabled account or a role change takes effect at once.
- Two separate sessions and cookies (`biftu.sid`, `biftu.cust.sid`), both
  HttpOnly and SameSite=Lax, Secure in production, 8 hours with rolling
  renewal. Sessions live in the database.
- Login throttle: 8 failures per IP + name in 15 minutes. Every attempt is
  recorded in `login_activity`.
- CSRF: a state change needs a same-origin `Origin` or `Sec-Fetch-Site`. A
  request with neither is refused.
- Helmet sets a strict CSP with no inline script.
- Permissions are checked on the backend for every protected route.

**H1 — the session secret can silently fall back to a public value (High).**
`config/sessions.js` refuses to start only when `NODE_ENV === 'production'`
and the secret is missing or short. If the process starts without `NODE_ENV`,
which is easy on Windows, the app uses the literal string
`biftu-pharmacy-development-secret` and does not warn. A known signing secret
lets an attacker forge a session cookie. Recommended fix: fail closed whenever
`SESSION_SECRET` is missing or shorter than 32 characters, keep the fallback
only for `NODE_ENV === 'test'`, and print a warning in development. This is a
configuration change, so it is recorded here and not applied in this phase.

**M1 — login throttle is per process (Medium).** The counter lives in a
`Map`. A restart clears it, and two server processes do not share it. Fine for
one local process; a shared store is needed before a multi-process deployment.

## 3. Authorization and permissions (good)

- 23 permission codes, four roles, a fixed matrix in migration `002`, and
  `returns.view` added in `005`. The matrix is documented in `docs/api.md`.
- A role change takes effect within 60 seconds (permission cache TTL) and a
  deactivated account at once.
- A first-login account can only read its profile and change its password;
  every other route answers `403 password_change_required`.
- The dashboard route is the one place that adapts to the role: it sends the
  cashier summary (no cost, no profit, no month figure) when the role lacks
  `reports.view`.
- Verified live: all 50 documented routes answer `401` without a session
  (except the public ones), so no route is open by mistake.

**H2 — there is no staff account management (High).** There is no endpoint or
screen to add, edit, disable or reset a staff account. Accounts are created by
the seed script or by hand in MySQL. The permission codes `users.manage` and
`settings.manage` are declared but unused. Until this exists, onboarding and
offboarding depend on database access. This is the first item of the next
phase, not a defect in today's code.

## 4. Medicine management (good)

- Codes are unique. A new medicine without a code gets a temporary unique code
  and then `MED-0000x`; two medicines cannot share a code.
- Stock is always the sum of active, not-expired batches; a client cannot write
  a stock column.
- Opening stock and its movement are written in one transaction, and an expiry
  date is required for it.
- Disable instead of delete. A disabled medicine cannot be sold.
- Prices are decimal columns; the UI shows two places.

**M2 — an unknown `category_id` or `manufacturer_id` gives `500` (Medium).**
`medicineService.create`/`update` do not check that the referenced row exists.
The foreign key then rejects the insert with `ER_NO_REFERENCED_ROW_2`, which
the error handler does not map, so the client sees a generic server error.
Recommended: check the two ids in the service and return `422` with the field
name, or map that error code to `422` in `app.js`.

**L1 — a duplicate code says only "This record already exists."** The `409` is
correct, but the message does not name the code. A short message is better.

**L2 — `PUT /api/medicines/:id` is a full replace.** A partial body fails
validation instead of merging fields. The API document says this. Acceptable.

## 5. Sales and payment processing (good)

- One transaction per sale: medicine rows and batches are locked
  (`FOR UPDATE`), stock is taken oldest-expiry-first, then sale, items,
  payment and movements are written.
- `client_reference` is required (8–64 characters) and unique. A repeat submit
  returns the first sale with `200 duplicate: true` and touches no stock. The
  `ER_DUP_ENTRY` race is caught and mapped to the same duplicate answer.
- Stock cannot go below zero; two concurrent checkouts for the last boxes give
  one `201` and one `409` (test 7 of `tests/integrity.test.js`).
- Money: `total = subtotal − discount`, discount clamped to the subtotal, one
  payment row with the total.
- Cancel puts every line back and writes movements. A sale with a return
  cannot be cancelled, and a second cancel does nothing.
- A failed sale leaves no sale, payment, item or movement (test 10).

**M3 — the sale `note` field is not validated or cut (Medium/Low).** The route
does not validate `note`, and the service stores `input.note` as it arrives.
It is a bind parameter, so it is safe from injection, but a very large string
can reach the `sales` column. Recommended: trim and limit it to 500 characters
in the route.

**L3 — `GET /api/sales` summary `sale_count` includes cancelled sales**, while
the money totals exclude them. The label should say "all sales" or the count
should exclude cancelled sales.

## 6. Returns and refunds (good)

- One transaction per return: the sale is locked, each line is checked against
  the sold quantity and the already returned quantity, then return, items,
  restock movements and the refund row are written.
- The refund uses the sale's real price: unit price × the discount factor,
  rounded to 2 places. The money over all returns can never pass the sale
  total.
- One `refunds` ledger row per return. Reports and the dashboard read refunds
  only from this ledger, so a refund is never counted twice.
- Restock by condition: `sellable` goes back to the batch, `quarantine`
  (default) and `damaged` do not.
- `client_reference` is required and unique; a repeat submit is a `200`
  duplicate with no second refund.
- A cancelled or unpaid sale cannot take a return.

No new defect was found here.

## 7. Batch and expiry management (good)

- Same medicine + same batch number = one box. A different expiry date is a
  `409 batch_expiry_conflict` in both stock-in and purchase. The old expiry is
  never overwritten (tests 4 and 6).
- Migration `006` adds UNSIGNED columns and CHECK constraints
  (`quantity_available >= 0`, `quantity_received >= 0`).
- Expired batches are never sold; alerts, valuation and reports use active,
  not-expired batches.

**L4 — a batch `selling_price` is stored but not used for sales.** The sale
uses the catalog price. The batch price is shown on the medicine page. This is
consistent with "purchase does not change catalog prices", but a user may
expect a batch price to win. A short note on the medicine screen would remove
the doubt.

## 8. Inventory and stock movements (good)

- Every stock change writes a movement with `quantity_before` and
  `quantity_after` in the same transaction; test 12 walks the chain and matches
  it to the current stock.
- Adjust needs a reason of at least 5 characters, refuses a zero change, and
  refuses to go below zero (`409`).
- A positive adjustment without a batch needs an expiry date and creates a
  batch.

**L5 — invalid movement `type` in `/api/reports/stock-movements` returns an
empty list** instead of `422`. `/api/inventory/movements` uses a fixed list and
ignores an unknown value. Small inconsistency.

## 9. Suppliers and purchases (good)

- A supplier is never deleted, and a purchase is never edited after it is
  received.
- A purchase is one transaction: purchase, items, batches, movements. A failure
  at any line rolls everything back (test 9).
- Purchases do not change catalog prices (test 5). The batch keeps the invoice
  prices.
- `client_reference` is required and unique; a repeat is a `200` duplicate.

**M4 — there is no supplier payment ledger (Medium).** A purchase records a
total but no amount paid, payment method or balance. Money owed to suppliers
cannot be reported. This is a named next-phase item.

## 10. Financial reports and refunds (good, one medium finding)

- Gross = sum of the totals of non-cancelled sales. Refunds come from the
  `refunds` ledger. Net = gross − refunds. The same rule is used by the
  dashboard, the sales report, the sales list and the cashier summary.
- Daily, weekly and monthly rows carry gross, refund and net.
- Revenue per medicine excludes cancelled sales.

**M5 — the three big report endpoints cap their rows at 5000 and compute the
totals in JavaScript from those rows (Medium).** `/api/reports/sales`,
`/api/reports/purchases` and `/api/reports/stock-movements` use
`LIMIT 5000` with no pagination and no warning. Above 5000 rows in the chosen
range, the totals silently under-report. Recommended: compute totals with SQL
`SUM` over the whole range, and paginate or export the row list separately.

## 11. Database integrity (good)

- 25 tables, six numbered migrations, no migration edited after it was applied.
- Foreign keys link sales, items, batches, purchases, returns and refunds.
  Unique keys protect medicine code, `client_reference` (sales, purchases,
  returns) and receipt/PO/return numbers.
- CHECK constraints and UNSIGNED columns protect stock.
- `deleted_at` is not used; history is kept.
- The dev database was left clean in the prior phase (only `admin`), and this
  phase added no business data.

## 12. SQL security and search (good)

- Every query is parameterised. No user text is concatenated into SQL.
- The only dynamic SQL fragments are sort and filter names, taken from fixed
  maps (`SORTS`, `STOCK_FILTERS`, movement type list, status list).
- `likeTerm()` escapes `\`, `%` and `_` and is used by medicines, suppliers,
  purchases, sales, returns and movements. Searches for `%`, `_`, `100%` and
  `%%` return only real matches (tests 13, 14, 15).
- Odd input (`O'Brien`, quotes, backslash, `1=1`, `; DROP TABLE ...`) is safe.
- Page size has a hard maximum on every list; the page number is clamped.

## 13. Error handling (good, one low finding)

- One error shape. `ApiError` carries status, message and code.
- Database connection errors give `503`. Bad JSON gives `400`. Duplicate keys
  give `409`. A 10-second API timer prevents a hung request.
- Validation errors give `422` with a field list, and the UI shows the message.

**L6 — the generic duplicate-key message hides which field clashed.** A small
map per table would give a clearer message (for example medicine code).

## 14. Frontend integration (good)

- Every view uses the same API helper, checks `res` and shows a message.
- All user data placed in HTML goes through `UI.esc` (checked in the views and
  in both printable receipts). Numbers use `UI.money`.
- The checkout, return and purchase forms hold one reference for the form, so
  a double click cannot post twice, and a retry of the same form is a
  duplicate answer.
- Views call the same endpoints that this document lists; no view calls a
  route that does not exist.
- One gap: `frontend/legacy/` and `frontend/pages/` still exist. `legacy` is
  documented as unused; `pages/` is empty. They are harmless but could confuse
  a new reader.

## 15. Responsive design (good, not viewed this phase)

- `frontend/css/style.css` has breakpoints at 1180 px, 1000 px, 900 px and
  680 px, plus a print sheet for receipts. The sidebar becomes a drawer below
  900 px.
- Tables sit in scroll containers; forms use a two-column grid that becomes one
  column on small screens.
- No layout was viewed in a browser in this phase, so this is a reading of the
  CSS, not a visual check. A screen check at 360 px, 768 px and 1280 px is
  still to do.

## 16. Documentation accuracy

- `docs/api.md` was written from the code and then checked route by route: all
  50 endpoints answer (with `401` when there is no session, or `422` for a
  missing login body), and none is missing.
- The document lists what is **not** implemented (settings, staff, customers,
  orders, separate batch/category/payment resources, profit report, backup
  route) so no reader expects them.
- `README.md` was out of date (it still said the business screens were
  "next phases" and left inventory, sales, stock and reports unticked). It is
  corrected in this phase, and it now links to the API document.
- `docs/database.md` lists migration `006`.

## 17. Testing (good)

- 110 automated tests, all green (see the final report).
- The tests use the real server, the real test database and the real routes.
- They cover auth and permissions, sales, duplicate submit, returns and
  refunds, reports, pagination, search escaping, concurrency, rollback,
  invoices and batch rules.

Gap: there is no automated browser test. The UI is checked by hand only.

---

## Findings by priority

| ID | Priority | Finding | Status |
| --- | --- | --- | --- |
| H1 | High | Session secret falls back to a public value when `NODE_ENV` is not `production` | Documented, needs a decision |
| H2 | High | No staff account management endpoint or screen | Next phase (item 1) |
| M1 | Medium | Login throttle is in memory, per process | Documented |
| M2 | Medium | Unknown `category_id`/`manufacturer_id` gives `500` instead of `422` | Documented |
| M3 | Medium | Sale `note` is not validated or length-limited | Documented |
| M4 | Medium | No supplier payment ledger | Next phase (item 4) |
| M5 | Medium | Report totals silently stop at 5000 rows | Documented |
| L1 | Low | Duplicate-code message does not name the code | Documented |
| L2 | Low | `PUT /api/medicines/:id` is a full replace | Documented in the API file |
| L3 | Low | Sales list `sale_count` includes cancelled sales | Documented |
| L4 | Low | Batch `selling_price` is stored but not used at sale time | Documented |
| L5 | Low | Invalid movement `type` in the report returns an empty list | Documented |
| L6 | Low | Generic duplicate-key message | Documented |
| L7 | Low | Unused `frontend/legacy/` and empty `frontend/pages/` | Documented |
| L8 | Low | No automated browser test | Next phase (item 7) |

Only documentation was changed in this phase, as the brief asked. No
behaviour, schema or business record was changed. Each finding above has a
clear owner in the next-phase list in the final report.

---

# Review phase 3 — 14 December 2026

Scope: point of sale, medicine gallery, customer dashboard, authentication
(login, 2FA, sessions, staff accounts) and image handling. This was a
read-through of `pos.js`, `medicines.js`, `customer-dashboard.js`, `ui.js`,
`saleService.js`, `medicineService.js`, `authService.js`, `authController.js`,
`customerAuthController.js`, `permissions.js`, `sessions.js`, `app.js` and the
related routes and migrations.

## Status of earlier findings

| ID | Finding | Status now |
| --- | --- | --- |
| H1 | Session secret falls back to a public value | **Fixed.** `config/sessions.js` now refuses to start without both secrets, each at least 32 characters, in every environment. |
| H2 | No staff account management | **Fixed.** `routes/users.js`, `userService.js`, `views/staff.js` and `tests/staff.management.test.js` add create, edit, disable and password reset. |
| M2 | Unknown `category_id`/`manufacturer_id` gives `500` | **Fixed.** The service checks both ids and answers `400` (tests `medicine.validation.test.js`). |
| M3 | Sale `note` is not validated or length-limited | **Still open.** `saleService.createSale` stores `input.note` without trim or a limit. |

## What was checked and is sound

- **Point of sale.** The browser sends prices only for display. The server
  reads `selling_price` from the database under `FOR UPDATE`, takes stock
  oldest-expiry-first and refuses a short batch. `client_reference` makes a
  double submit a `200 duplicate` and the unique key covers the race.
  Discount is clamped to the subtotal on the server. Money is rounded to two
  places once, in `money()`.
- **Medicine gallery (customer).** The route requires a customer session, the
  list is forced to `active: '1'` and the page size is capped at 100 by
  `pageParams`. Only catalog fields are sent back; purchase cost is not.
- **Customer dashboard.** Every dynamic value goes through `UI.esc` or
  `UI.medicineImage`. The profile loads from `/api/customer/auth/me` and a
  failed call returns the browser to the sign-in page.
- **Authentication.** Sessions keep the user id only and the account row is
  read on every request, so a disable or a role change is immediate. The
  session id is regenerated on login and after 2FA. A pending 2FA sign-in
  expires after five minutes. Passwords use bcrypt cost 12, an unknown
  username still burns time, and repeated failures lock the account.
- **Image handling.** The placeholder is used when a medicine has no image or
  when the file is missing. The resolver now needs the name (or the brand),
  the strength and the dosage form to agree before it assigns a file, so an
  uncertain match gives the placeholder instead of a wrong picture.

## New findings

**H3 — the 2FA code step has no throttle (High).**
`POST /api/auth/2fa/verify` and `POST /api/auth/2fa/recover` have no counter.
After one correct password an attacker has five minutes of unlimited tries at
a six-digit code or a recovery code. Recommended: reuse
`createLoginLimiter` keyed by `ip|username` from `req.session.pending2fa`,
allow about 5 tries, and count a bad code as a failure. `authController`
already has the pattern for the first step.

**M6 — the security policy blocks the image URLs the form offers (Medium).**
`app.js` sets `imgSrc: ["'self'", 'data:']`, but the medicine form accepts an
`https://...` address and the API accepts any string up to 500 characters. A
remote image is blocked by the browser and quietly becomes the placeholder.
Recommended: allow `https:` for `imgSrc`, or refuse an `image_url` that does
not start with `/images/medicines/` and say so in the form.

**M7 — the image organizer writes without an audit row and without a limit
(Medium/Low).**
`medicineService.organizeImages` updates every matching medicine in a loop.
It receives `user` and `ip` but ignores them, so the change does not appear in
`audit_logs`, unlike every other write action. Recommended: write one audit
row with the number of medicines changed.

**L9 — the customer dashboard fallback escape does not escape (Low).**
`customer-dashboard.js` defines `esc()` that returns the raw value when
`window.BiftuUI` is missing. If `ui.js` fails to load, medicine names reach
`innerHTML` unescaped. Recommended: use a small text-node escape as the
fallback.

**L10 — the image resolver uses synchronous file checks (Low).**
`resolveMedicineImage` calls `fs.existsSync` up to a few times for every row of
every list request, on the request thread. With 100 rows this blocks the event
loop. Recommended: read the image folder once at startup or cache the result
per medicine.

**L11 — the cart shows the price from the search result (Low).**
If a price changes between the search and the checkout, the cart total differs
from the total the server saves. The server is correct; the browser shows the
old price until the modal opens. Acceptable, but a note in the cart or a
refresh before payment would remove the doubt. No defect in money handling.

**M8 — staff creation used a second connection inside a transaction
(Medium, fixed).**
`userService.create` opened a transaction, then `roleId()` asked the pool for
a second connection. With the test pool limited to one connection, that call
waited for the connection the transaction held, so `POST /api/users` never
answered and `tests/staff.management.test.js` hung. `roleId()` now takes the
transaction connection, and the test file passes 8/8. In production the pool
has ten connections, so the request only used an extra connection; the deadlock
still appears when the pool is busy.

## Result

No critical issue was found in this phase. The sale transaction, the customer
boundary and the image fallback behave as documented. H3 and M6 are the two
items worth fixing before a public deployment. M8 is fixed in this phase.

## Verification

- Backend suite: 142 tests, 142 pass, 0 fail (`node --test
  --test-concurrency=1 ../tests/`).
- Browser suite: 16 tests, 16 pass (`npx playwright test`).
- Image resolver, checked against the test database: `Paracetamol 500 mg
  Tablet` gets `paracetamol-500-mg-tablet.jpg`, `Amoxicillin 250 mg Capsule`
  gets `amoxicillin-250-mg-capsule.jpg`. A different strength or form (for
  example `Paracetamol 500 mg Capsule` or `Amoxicillin 500 mg Capsule`) and an
  unknown medicine get no image and show the placeholder. `POST
  /api/medicines/images/organize` changed 2 of 5 rows and left the other 3
  empty.
- The images are served from `frontend/images/medicines/`; the attribution file
  sits in the same folder.
- Not checked by eye: the look of the gallery and the POS cards in a browser
  at each screen size. The placeholder file exists at
  `frontend/images/medicine-placeholder.svg`.
