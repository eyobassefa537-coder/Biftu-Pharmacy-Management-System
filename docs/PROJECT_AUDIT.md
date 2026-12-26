# BIFTU PHARMACY MANAGEMENT SYSTEM
## COMPLETE PROJECT REQUIREMENTS AND IMPLEMENTATION AUDIT

> **Status note (later the same day).** This is the read-only audit from
> before the final development task. The missing items it lists — sidebar and
> profile logout, the image fallback, the 2FA limit, the sale-note limit,
> customers, settings, notifications, VAT/TIN and sales analytics — are now
> implemented and tested. The current status is in
> `docs/IMPLEMENTATION_STATUS.md` and `docs/PROJECT_COMPLETION_REPORT.md`.
> Keep this file as the record of what was found.

Date: 14 December 2026  
Auditor: Freebuff (read-only audit, no code changed)  
Scope: the whole working tree — backend, frontend, database, tests, documentation.

### How this audit was done

- Read every route, controller, service, middleware, view, page and migration.
- Ran the full backend suite: **142 tests, 142 pass, 0 fail**.
- Ran the browser suite: **16 tests, 16 pass**.
- Ran the app and looked at three screens in Chrome: medicines, POS, customer gallery.
- Compared the HTTP security policy with the image fallback code (tested in Chrome).
- Ran a database backup and checked the file.
- Checked the medicine image pipeline against the live database.

Status labels used:

| Label | Meaning |
| --- | --- |
| COMPLETED AND TESTED | Works, and a test or a real run proves it. |
| IMPLEMENTED BUT NOT FULLY TESTED | The code exists and works in the code path, but no automated test covers it. |
| PARTIALLY COMPLETED | Some of the requirement works; a named part is missing. |
| NOT IMPLEMENTED | No code exists. |
| NEEDS CLIENT CONFIRMATION | Cannot be judged without your decision. |

---

## PART 1 — ORIGINAL 27 PROJECT REQUIREMENTS

| ID | Section | Status | Evidence | Remaining work |
| --- | --- | --- | --- | --- |
| P1-01 | Project Overview | IMPLEMENTED BUT NOT FULLY TESTED | `README.md` describes the pharmacy, location and stack. | A formal one-page project overview is not a separate document. |
| P1-02 | Technology Stack | IMPLEMENTED BUT NOT FULLY TESTED | HTML/CSS/JS, Node/Express, MySQL 8, 8 migrations. `README.md`. | None. |
| P1-03 | Authentication and Authorization | COMPLETED AND TESTED | `authService.js`, `permissions.js`, `sessions.js`; tests `auth.staff`, `authorization`, `sessions`, `firstLogin`, `first-owner.setup`. | 2FA code step has no throttle (see P4). |
| P1-04 | Admin Dashboard | PARTIALLY COMPLETED | `dashboard.js` with KPI, warnings, recent sales, quick actions; role-aware cashier view. | No sidebar logout, no Customers, Notifications or Settings screen. |
| P1-05 | Medicine Management | COMPLETED AND TESTED | `medicineService.js`; tests `pharmacy` 1–2, `medicine.validation`; images verified. | None. |
| P1-06 | Medicine Category Management | IMPLEMENTED BUT NOT FULLY TESTED | Categories create/edit inside the Medicines screen; `saveCategory`. | No automated test for category create/edit. |
| P1-07 | Inventory Management | COMPLETED AND TESTED | `inventoryService.js`; tests `pharmacy` 15–16, `integrity` 12. | None. |
| P1-08 | Batch and Expiry Management | COMPLETED AND TESTED | Batches, expiry rules; tests `integrity` 4, 6, 8 and `pharmacy` 13, 13b. | None. |
| P1-09 | Point of Sale | COMPLETED AND TESTED | `pos.js`, `saleService.js`; tests `pharmacy` 3–11e, `integrity` 7; browser test "a sale deducts stock". | None. |
| P1-10 | Sales Management | COMPLETED AND TESTED | List, detail, cancel; tests `pharmacy` 3–11d. | None. |
| P1-11 | Receipt Generation | IMPLEMENTED BUT NOT FULLY TESTED | `BiftuReceipt.html()` and print CSS. | No test asserts the receipt content or print view. |
| P1-12 | Purchase Management | PARTIALLY COMPLETED | `purchaseService.js`, `purchases.js`; tests `integrity` 3–5, 9 and `pharmacy` 12. | No draft/confirm step: a purchase is received the moment it is saved. |
| P1-13 | Supplier Management | COMPLETED AND TESTED | `supplierService.js`, `suppliers.js`; used in `pharmacy` and `integrity`. | No dedicated supplier test file. |
| P1-14 | Customer Management | PARTIALLY COMPLETED | Customer sign-up, sign-in, profile, gallery. No staff screen or API to list/manage customers. | Staff-side customer list and record view. |
| P1-15 | Sales Returns | COMPLETED AND TESTED | `returnService.js`; tests `returns` 1–12. | None. |
| P1-16 | Reports and Analytics | PARTIALLY COMPLETED | `reportService.js`, 10 report endpoints, pagination tests. | No profit report; report totals cap at 5000 rows. |
| P1-17 | Staff Management | COMPLETED AND TESTED | `userService.js`, `staff.js`; tests `staff.management` 8/8; browser test. | None. |
| P1-18 | Notification System | PARTIALLY COMPLETED | `/api/notifications/alerts` builds alerts from stock; dashboard shows warnings. | No notification screen or bell; no SMS or email. |
| P1-19 | Security Requirements | PARTIALLY COMPLETED | bcrypt, CSRF guard, Helmet CSP, rate limit, audit log, tested. | 2FA endpoints unthrottled; image `onerror` fallback blocked by CSP. |
| P1-20 | Database Design | COMPLETED AND TESTED | 25 tables, 8 migrations, foreign keys, CHECK constraints; `integrity` tests. | None. |
| P1-21 | User Interface and Design | IMPLEMENTED BUT NOT FULLY TESTED | Shared CSS, responsive breakpoints, mobile browser test passes. | Not viewed at 360/768/1280 px in this audit. |
| P1-22 | Backup and Data Recovery | IMPLEMENTED BUT NOT FULLY TESTED | `dev-db.sh backup` wrote `biftu_pharmacy_20261214-104842.sql` (68 KB) during this audit; daily backup script and scheduler exist. | Restore was not run in this audit. |
| P1-23 | Testing Requirements | PARTIALLY COMPLETED | 142 backend + 16 browser tests pass. | Receipts, category management, image failure and supplier CRUD have no test. |
| P1-24 | Ethiopian Pharmacy Requirements | NEEDS CLIENT CONFIRMATION | ETB currency, Jimma address, `TIN` column unused, no VAT and no Amharic UI. | Confirm VAT, TIN, fiscal receipt and language needs. |
| P1-25 | Development Rules | COMPLETED AND TESTED | Work is local, no deploy, no data loss, tests before claims. | None. |
| P1-26 | Required Project Deliverables | PARTIALLY COMPLETED | README, API, database, install, code review. | 7 of the 10 requested documents are missing (Part 6). |
| P1-27 | First Action and Project Inspection | COMPLETED AND TESTED | Setup page, install guide, migration and seed scripts. | None. |

---

## PART 2 — ADDITIONAL REQUIREMENTS

### A. Administrator and staff authentication

| ID | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| A-01 | First administrator setup | COMPLETED AND TESTED | `setup.html`, `setupService.js`; `first-owner.setup` 7 tests. |
| A-02 | Owner creates own admin name and password | COMPLETED AND TESTED | Setup form; password policy. |
| A-03 | Secure password hashing | COMPLETED AND TESTED | bcrypt cost 12 in `passwords.js`. |
| A-04 | Staff and customer auth kept apart | COMPLETED AND TESTED | Two cookies, two stores; `auth.staff` "staff and customer logins are separate". |
| A-05 | Role-based permissions | COMPLETED AND TESTED | 4 roles, 23 codes; `authorization` 7 tests. |
| A-06 | Secure session management | COMPLETED AND TESTED | Session id regenerated; DB store; idle timeout; `sessions` tests. |
| A-07 | Password change | COMPLETED AND TESTED | `PUT /api/auth/password`; `auth.staff` tests. |
| A-08 | Account activation and deactivation | COMPLETED AND TESTED | `staff.management`; deactivated account refused on next request. |
| A-09 | Secure logout | COMPLETED AND TESTED | `POST /api/auth/logout`; `auth.staff` "logout destroys the session row and clears the cookie". |

### B. Customer authentication and dashboard

| ID | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| B-01 | Customer Sign In button | COMPLETED AND TESTED | `index.html` link; browser test. |
| B-02 | Customer Sign Up button | COMPLETED AND TESTED | `index.html`, `customer-signup.html`. |
| B-03 | Separate login and registration pages | COMPLETED AND TESTED | `customer-signin.html`, `customer-signup.html`. |
| B-04 | Separate customer dashboard | COMPLETED AND TESTED | `customer-dashboard.html`; browser test. |
| B-05 | No access to staff dashboards | COMPLETED AND TESTED | `customer.improvements` "a customer cookie cannot open staff routes". |
| B-06 | No access to other customers' data | COMPLETED AND TESTED | `/me` returns the session customer only; tested. |
| B-07 | Catalog and public information | COMPLETED AND TESTED | `/api/customer/auth/medicines`, gallery verified in Chrome. |

### C. Medicine management improvements

| ID | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| C-01 | Medicine name | COMPLETED AND TESTED | Schema, form, API; `pharmacy` 1. |
| C-02 | Generic name | COMPLETED AND TESTED | Schema, form, search. |
| C-03 | Brand name | COMPLETED AND TESTED | Schema, form, search. |
| C-04 | Strength | COMPLETED AND TESTED | Schema, form, image matching. |
| C-05 | Dosage form | COMPLETED AND TESTED | Schema, form, image matching. |
| C-06 | Manufacturer | COMPLETED AND TESTED | Table, metadata endpoint, form. |
| C-07 | Category | COMPLETED AND TESTED | Table, metadata endpoint, filter. |
| C-08 | Medicine image | COMPLETED AND TESTED | Auto photo/label card; verified in Chrome and by script. |
| C-09 | Barcode | COMPLETED AND TESTED | Column, search field (`pharmacy` search tests). |
| C-10 | Expiry information | COMPLETED AND TESTED | Batches; `pharmacy` 13, 13b. |
| C-11 | Batch number | COMPLETED AND TESTED | `integrity` 4, 6; `pharmacy` 12. |
| C-12 | Purchase price | COMPLETED AND TESTED | Catalog cost and batch price; `integrity` 5. |
| C-13 | Selling price | COMPLETED AND TESTED | Catalog price used by sales; `pharmacy` 3. |
| C-14 | Stock quantity | COMPLETED AND TESTED | Sum of active batches; `pharmacy` 3–11. |
| C-15 | Prescription classification | COMPLETED AND TESTED | `prescription_type` and `requires_prescription`. |
| C-16 | Records linked to inventory and batches | COMPLETED AND TESTED | Foreign keys; `integrity` 12. |

### D. Automatic medicine image gallery

| ID | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| D-01 | Find suitable images automatically | COMPLETED AND TESTED | `medicineImageService.js`; 26/26 demo medicines got an image. |
| D-02 | Assign appropriate images | COMPLETED AND TESTED | Strict name/brand + strength + form rule; wrong-form case returned a card. |
| D-03 | Visual gallery | COMPLETED AND TESTED | Customer gallery screenshot viewed. |
| D-04 | Display in the catalog | COMPLETED AND TESTED | Admin table and POS screenshot viewed; 26 image requests, all 200. |
| D-05 | Handle missing images gracefully | PARTIALLY COMPLETED | The server always writes a label card, but the browser `onerror` fallback is blocked by the security policy (proven in Chrome). |
| D-06 | Prevent wrong assignments | COMPLETED AND TESTED | Uncertain strength/form gets a card, never a photo. |
| D-07 | Validate image URLs and sources | IMPLEMENTED BUT NOT FULLY TESTED | The route accepts only local `/images/medicines/...` paths; no automated test. |
| D-08 | Works locally | COMPLETED AND TESTED | Files served from `frontend/images/medicines/`; no download at request time. |

### E. Visual point of sale

| ID | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| E-01 | Professional visual POS | COMPLETED AND TESTED | Screenshot viewed. |
| E-02 | Medicine search | COMPLETED AND TESTED | Browser test and `pharmacy` search tests. |
| E-03 | Medicine images | COMPLETED AND TESTED | Screenshot; image requests 200. |
| E-04 | Shopping cart | COMPLETED AND TESTED | Browser test, sale tests. |
| E-05 | Quantity management | COMPLETED AND TESTED | Cart controls; stock cap tested. |
| E-06 | Available stock display | COMPLETED AND TESTED | POS list, cart, confirm modal. |
| E-07 | Accurate calculations | COMPLETED AND TESTED | `integrity` 11 money figures; server pricing. |
| E-08 | Payment processing | COMPLETED AND TESTED | Method and paid row saved in the sale transaction. |
| E-09 | Receipt generation | IMPLEMENTED BUT NOT FULLY TESTED | Receipt modal and print CSS; no test. |
| E-10 | Automatic inventory updates | COMPLETED AND TESTED | `pharmacy` 3–11, `integrity` 12. |

### F. Purchase and supplier management

| ID | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| F-01 | Add and manage suppliers | COMPLETED AND TESTED | `supplierService.js`; used in tests. |
| F-02 | Create purchases | COMPLETED AND TESTED | `pharmacy` 12, `integrity` 3. |
| F-03 | Record supplier invoices | COMPLETED AND TESTED | `supplier_invoice_no` stored and shown. |
| F-04 | Record quantities | COMPLETED AND TESTED | `purchase_items.quantity_received`. |
| F-05 | Record purchase prices | COMPLETED AND TESTED | Batch and item prices. |
| F-06 | Record batch numbers | COMPLETED AND TESTED | `integrity` 4, 6. |
| F-07 | Record expiry dates | COMPLETED AND TESTED | Batch expiry rules. |
| F-08 | Confirm received purchases | NOT IMPLEMENTED | A purchase is saved as `received` at once; there is no draft and no confirm step. |
| F-09 | Update inventory only after receipt | PARTIALLY COMPLETED | Stock changes when the purchase is saved, which is also its receipt. No separate gate. |
| F-10 | Maintain purchase history | COMPLETED AND TESTED | List, detail, pagination test. |

### G. Low-stock and replenishment workflow

| ID | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| G-01 | Display low-stock medicines | COMPLETED AND TESTED | Dashboard, inventory alerts; `pharmacy` 7. |
| G-02 | Show current stock | COMPLETED AND TESTED | Inventory and dashboard. |
| G-03 | Show minimum stock levels | COMPLETED AND TESTED | Schema, forms, alerts. |
| G-04 | Authorised staff start replenishment through purchases | PARTIALLY COMPLETED | A purchase can be made, but nothing links a low-stock row to a prefilled purchase. |
| G-05 | Connect replenishment to suppliers | COMPLETED AND TESTED | A purchase requires a supplier. |
| G-06 | Maintain stock movement history | COMPLETED AND TESTED | `integrity` 12, `pharmacy` 15. |

### H. Logout button (new requirement)

| ID | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| H-01 | Logout at the very bottom of the sidebar | NOT IMPLEMENTED | `dashboard.html` has no logout in the sidebar. |
| H-02 | Below all navigation items | NOT IMPLEMENTED | Same. |
| H-03 | Logout icon and the text "Logout" | NOT IMPLEMENTED | The only control says "Sign out" in the top bar. |
| H-04 | Stays visible in a scrollable sidebar | NOT IMPLEMENTED | Same. |
| H-05 | Logout in the top-right profile menu | NOT IMPLEMENTED | There is no profile menu; a plain "Sign out" button sits beside the name. |
| H-06 | Both options use the backend logout | PARTIALLY COMPLETED | The top-bar button calls `POST /api/auth/logout`; there are no second or third options. |
| H-07 | Destroy the session | COMPLETED AND TESTED | `destroy(req)`; `auth.staff` test. |
| H-08 | Clear the session cookie | COMPLETED AND TESTED | `res.clearCookie('biftu.sid')`; test checks the cookie. |
| H-09 | Redirect to the login page | COMPLETED AND TESTED | `window.location.replace('/')` after logout. |
| H-10 | Block protected pages after logout | COMPLETED AND TESTED | `firstLogin` "a closed account cannot open a protected page"; `sessions` tests. |
| H-11 | Keep customer logout separate | COMPLETED AND TESTED | Different route, cookie and tests. |
| H-12 | Responsive interface | PARTIALLY COMPLETED | The top bar collapses on mobile (browser test); the missing sidebar item cannot be checked. |

---

## PART 3 — ADMIN DASHBOARD AND UI

| Area | Status | Notes |
| --- | --- | --- |
| Sidebar navigation | COMPLETED AND TESTED | 12 links, permission-filtered. |
| Dashboard statistics | COMPLETED AND TESTED | KPI cards, role-aware. |
| Medicines | COMPLETED AND TESTED | Table, search, filters, add/edit, images. |
| Categories | IMPLEMENTED BUT NOT FULLY TESTED | Modal in Medicines; no automated test. |
| Inventory | COMPLETED AND TESTED | Alerts, valuation, adjust, stock-in. |
| Purchases | COMPLETED AND TESTED | List, detail, create. |
| Suppliers | COMPLETED AND TESTED | List, create, edit. |
| POS | COMPLETED AND TESTED | Visual, cart, receipt. |
| Sales | COMPLETED AND TESTED | List, detail, cancel. |
| Returns | COMPLETED AND TESTED | Lookup, return, refund. |
| Customers | NOT IMPLEMENTED | No staff screen or API. |
| Reports | COMPLETED AND TESTED | 10 endpoints, filters, print. |
| Staff | COMPLETED AND TESTED | Create, edit, disable, reset password. |
| Notifications | PARTIALLY COMPLETED | API only; no screen and no bell. |
| Settings | NOT IMPLEMENTED | `pharmacy_settings` table exists; no route and no screen. |
| Logout | PARTIALLY COMPLETED | Top-bar button works; sidebar and profile menu missing. |
| All controls work | PARTIALLY COMPLETED | No dead links found; the gaps above are missing items, not broken buttons. |

---

## PART 4 — DATABASE AND SECURITY

| Item | Status | Evidence |
| --- | --- | --- |
| MySQL connection and pool | COMPLETED AND TESTED | `config/db.js`, pool of 10, test pool of 1. |
| Schema | COMPLETED AND TESTED | 25 tables, 8 migrations. |
| Migrations | COMPLETED AND TESTED | `migrate.js`, applied on every test start. |
| Foreign keys | COMPLETED AND TESTED | Declared and exercised by tests. |
| Data integrity | COMPLETED AND TESTED | `integrity` 15 tests, CHECK constraints. |
| Password hashing | COMPLETED AND TESTED | bcrypt cost 12. |
| Session security | COMPLETED AND TESTED | DB store, HttpOnly, SameSite, timeout, regeneration. |
| SQL injection prevention | COMPLETED AND TESTED | All queries parameterised; `%`/`_` escape tests. |
| XSS protection | PARTIALLY COMPLETED | Escaping in views and strict CSP, but CSP also blocks the image fallback handler (see D-05). |
| Input validation | COMPLETED AND TESTED | express-validator on every write route. |
| Authorization | COMPLETED AND TESTED | Permission check on every protected route. |
| Rate limiting | PARTIALLY COMPLETED | Staff and customer login throttled; `/api/auth/2fa/verify` and `/2fa/recover` have no limit. |
| Audit logs | COMPLETED AND TESTED | `audit_logs` on every write action. |
| Environment protection | COMPLETED AND TESTED | `.env` in `.gitignore`; secrets of 32+ characters required or the app refuses to start. |
| Customer data privacy | COMPLETED AND TESTED | Own profile only; tests. |
| Backup and recovery | PARTIALLY COMPLETED | A backup was written during this audit; restore untested. |

---

## PART 5 — TEST RESULTS

Full backend run in this audit: **142 tests, 0 fail.** Browser run: **16 tests, 0 fail.**

| # | Area | Result | Evidence |
| --- | --- | --- | --- |
| 1 | Administrator authentication | PASS | `auth.staff`, `firstLogin`, `first-owner.setup` |
| 2 | Staff authentication | PASS | `auth.staff`, `staff.management` |
| 3 | Customer authentication | PASS | `auth.customer` 9, `customer.improvements` 10 |
| 4 | Logout | PARTIAL | Backend tested; sidebar/profile logout absent |
| 5 | Role-based authorization | PASS | `authorization` 7 |
| 6 | Medicine CRUD | PASS | `pharmacy` 1–2, `medicine.validation` 4 |
| 7 | Category management | NOT TESTED | No test creates or edits a category |
| 8 | Inventory calculations | PASS | `pharmacy` 3–11, `integrity` 12 |
| 9 | Batch tracking | PASS | `integrity` 4, 6; `pharmacy` 12 |
| 10 | Expiry restrictions | PASS | `pharmacy` 13, 13b; `returns` 7 |
| 11 | Medicine image gallery | PARTIAL | Verified in Chrome and by script; no committed test |
| 12 | Visual POS | PASS | `e2e/expanded` sale test; screenshot |
| 13 | Sales transactions | PASS | `pharmacy` 3–11e |
| 14 | Purchase transactions | PASS | `pharmacy` 12, `integrity` 3–9 |
| 15 | Supplier management | PARTIAL | Used in tests; no dedicated CRUD test |
| 16 | Stock replenishment | PASS | Purchase adds stock; `pharmacy` 12 |
| 17 | Sales returns | PASS | `returns` 1–12 |
| 18 | Refund calculations | PASS | `returns` 5, `reports` 1–8 |
| 19 | Receipt generation | NOT TESTED | No test asserts receipt content |
| 20 | Reports | PASS | `reports` 8, `report.pagination` 3 |
| 21 | Customer privacy | PASS | `customer.improvements` 7–8 |
| 22 | Database integrity | PASS | `integrity` 15 |
| 23 | Security protections | PASS | CSRF, headers, SQLi, rate limit, session tests |
| 24 | Dashboard navigation | PASS | Browser tests desktop and mobile |

---

## PART 6 — DOCUMENTATION

| # | Requested | Status | Existing equivalent |
| --- | --- | --- | --- |
| 1 | README.md | EXISTS, UPDATED | `README.md` (demo and image section added) |
| 2 | PROJECT_REQUIREMENTS.md | MISSING | — |
| 3 | IMPLEMENTATION_STATUS.md | MISSING | this audit covers it |
| 4 | USER_GUIDE.md | MISSING | — |
| 5 | ADMIN_GUIDE.md | MISSING | — |
| 6 | CUSTOMER_GUIDE.md | MISSING | — |
| 7 | LOCAL_SETUP_GUIDE.md | EXISTS AS EQUIVALENT | `docs/install.md` |
| 8 | DATABASE_GUIDE.md | EXISTS AS EQUIVALENT | `docs/database.md` |
| 9 | TESTING_REPORT.md | MISSING | evidence in this audit |
| 10 | PROJECT_COMPLETION_REPORT.md | MISSING | this audit |

Also present: `docs/api.md` (every endpoint) and `docs/code-review.md`.

---

## PART 7 — REQUIREMENTS SUMMARY

Audited feature items: 27 original sections + 78 additional requirements + 17 dashboard areas = **122 items**.

| Status | Count |
| --- | --- |
| COMPLETED AND TESTED | 88 |
| IMPLEMENTED BUT NOT FULLY TESTED | 9 |
| PARTIALLY COMPLETED | 16 |
| NOT IMPLEMENTED | 8 |
| NEEDS CLIENT CONFIRMATION | 1 |

Missing items: H-01–H-05 (sidebar and profile logout), F-08 (purchase confirm step), Customers screen, Settings screen.

Partial items:

1. D-05 image fallback (CSP).
2. F-09 stock gate on receipt.
3. G-04 replenishment link.
4. H-06 second/third logout entry points.
5. H-12 responsive logout.
6. P1-04 dashboard completeness.
7. P1-12 purchase flow.
8. P1-14 customer management.
9. P1-16 reports (no profit).
10. P1-18 notifications.
11. P1-19 security (2FA throttle).
12. P1-23 testing gaps.
13. P1-26 deliverables.
14. P3 notifications screen.
15. P3 logout placement.
16. P3 all controls.

---

## PART 8 — COMPLETION PERCENTAGE

**A. Local development completion (features only)**

- Strict score (only fully complete and tested items): 88 / 122 = **72.1%**
- Weighted score (tested = 1.0, implemented not tested = 0.9, partial = 0.5):
  (88 + 8.1 + 8) / 122 = 104.1 / 122 = **85.3%**

Both numbers are stated because they answer different questions: 72.1% of items are fully proven, and 85.3% of the work is in place.

**B. Overall project completion**

| Part | Weight | Score | Contribution |
| --- | --- | --- | --- |
| Features (Parts 1–3) | 50% | 85.3% | 42.65 |
| Testing (Part 5, 24 areas: 19 pass, 3 partial, 2 untested) | 20% | 85.4% | 17.08 |
| Documentation (3 of 10 present, 7 missing) | 15% | 30% | 4.50 |
| Deployment preparation (env, scripts, local DB, backup = 4 of 5; production setup missing) | 10% | 80% | 8.00 |
| Online hosting (not started, not requested) | 5% | 0% | 0 |

Overall: 72.23 / 100 = **72%**

The local application itself is at 85.3% weighted and 72.1% strict. The overall figure is lower because documentation and hosting work is not done.

---

## PART 9 — DEFECTS FOUND IN THIS AUDIT

1. **No sidebar or profile-menu logout (High, new requirement).** Only a top-bar "Sign out" button exists.
2. **Image fallback is blocked by the security policy (Medium).** Proven in Chrome: `script-src-attr 'none'` stops the `onerror` handler in `UI.medicineImage`, so a deleted image file shows a broken icon, not the placeholder.
3. **2FA code entry has no throttle (High).** `/api/auth/2fa/verify` and `/api/auth/2fa/recover` accept unlimited tries in the five-minute window.
4. **No purchase confirmation step (Medium).** Requirement F-08.
5. **No staff customer screen (Medium).** Requirement C/B and Part 3.
6. **No settings screen (Medium).** Table exists, no route or page.
7. **Notifications are API-only (Low/Medium).** No screen.
8. **Reports cap at 5000 rows without a warning (Medium).** From the earlier review, still open.
9. **Sale note is not length-limited (Low).** From the earlier review, still open.
10. **No profit report (Medium).** Depends on the specification; confirm with the client.

---

## PART 10 — RECOMMENDED NEXT PHASES

**Phase A — required fixes (1 day)**

1. Sidebar logout at the bottom with icon and "Logout"; logout inside a real profile menu; both call the backend logout; browser test.
2. Replace the inline `onerror` fallback with a script-based fallback that the CSP allows; add a test.
3. Add a login-style limiter to the 2FA verify and recover routes.
4. Cap the sale note.

**Phase B — missing screens (2–3 days)**

5. Staff customer list and customer detail (read-only plus enable/disable).
6. Settings screen for `pharmacy_settings`.
7. Notifications screen or bell with the existing alerts API.
8. Purchase draft and confirm step, with stock added only on confirm.

**Phase C — testing and reports (1–2 days)**

9. Tests for receipt content, category management, supplier CRUD, image URL rules and image fallback.
10. SQL totals for reports instead of the 5000-row cap.
11. Profit report if the client needs it.

**Phase D — documentation (1 day)**

12. Write the 7 missing documents, linking to the existing API, install and database guides instead of duplicating them.
13. Produce `TESTING_REPORT.md` and `PROJECT_COMPLETION_REPORT.md` from this audit.

**Phase E — client confirmation and hosting (later)**

14. Confirm VAT, TIN, fiscal receipt and language needs.
15. Prepare production settings, HTTPS and a process manager.
16. Only then discuss GitHub and online hosting.

---

## Approval

No code was changed in this audit. I am waiting for your approval before Phase A.

Answer with:

- **"Approve Phase A"** — I fix the four required items and add their tests.
- **"Approve all phases"** — I continue in the order above.
- Or name the items you want first.

---

## PHASE 2 — BANK TRANSFER WORKFLOW (2026-12-18)

This section records the bank-transfer Phase 2 work. Existing records and
features are kept. Bank account fields stay empty until the owner enters
real details. Nothing is deployed or pushed.

### Completed

1. **Bank transfer checkout** — the customer can pick `bank_transfer` at
   checkout. The order is saved with `payment_method = bank_transfer` and
   `payment_status = unpaid`. The checkout shows the owner's bank details from
   settings, or a message when they are not set yet.
2. **Bank details settings** — the owner can save bank name, account name,
   account number, branch and instructions. Customers read the same values
   from the payment-config endpoint.
3. **Payment proof** — the customer submits the bank reference, amount and a
   real proof file (JPG, JPEG, PNG or PDF). Each proof is tied to the order and
   the customer. The same reference cannot be sent twice for one order. The
   order moves to `payment_status = pending_verification`. A proof without a
   file is refused.
4. **Staff review** — staff with `orders.review` list proofs for an order and
   verify or reject them. Verify sets `payment_status = paid` and stores the
   verifier and time. Reject returns the order payment status to `pending`
   and stores the staff note. A proof can only be reviewed once and only under
   its order.
5. **Order stages** — pending → approved → preparing → ready → out for
   delivery → delivered. Cancel from approved, preparing or ready returns the
   stock. `delivered_at` is set on deliver.
6. **Delivery record** — staff save courier name and phone for an active
   delivery order. The customer sees the courier on their order list.
7. **Frontend wiring** — proof loading, verification and delivery save in the
   admin orders view; bank option, bank details and proof form on the customer
   cart and My Orders pages; bank fields in the settings form.
8. **Proof file upload and storage** — `backend/services/proofFileService.js`
   checks the real file bytes (JPEG, PNG and PDF signatures) and the matching
   file name. It ignores the browser content type. The file size limit is
   5 MB. Accepted files are stored under a random 32-character name in
   `backend/uploads/proofs` (configurable with `PROOF_UPLOAD_DIR`) and the
   folder is ignored by git. The upload route reads the file as the raw body:
   `POST /api/customer/orders/:id/payment-proof`. When a save fails or a bank
   reference is a duplicate, the new file is removed so no orphan is left.
9. **Proof file viewing** — the owning customer can open their proof file at
   `GET /api/customer/orders/:id/payment-proofs/:proofId/file`. Staff with
   `orders.review` can open it at
   `GET /api/orders/:id/payment-proofs/:proofId/file`. A cashier, another
   customer, an anonymous visitor or a wrong order id is refused. Files are
   sent inline with the stored type and `Cache-Control: private, no-store`.
10. **Customer status view** — the customer order list shows the latest proof
    status, bank reference, original file name, staff rejection note and a
    link to the file. The customer form has a file picker and shows the upload
    status. The admin order detail shows a proof image preview or a PDF link,
    plus verify and reject controls.
11. **Frontend cleanup** — shared `methodLabel`, `paymentBadge` and
    `bankAccountHtml` helpers live in `frontend/js/ui.js`. Unused code and
    duplicate labels were removed from the orders and cart views.
12. **Tests** — `tests/proof.upload.test.js` (6 tests) covers real PNG, JPEG
    and PDF uploads, invalid and oversized files, duplicate references and
    no orphan file, file viewing access rules, and reject then verify status
    updates. `tests/bank.transfer.phase2.test.js` (8 tests) now uploads real
    PNG files. Order, schema and offline sync regression tests pass (32 of
    32). The browser spec `e2e/bank-transfer.spec.js` (2 tests) covers
    checkout, an invalid file refusal, a real PNG upload, order linkage, staff
    preview and reject/approve, the customer paid status and refused access.
    Existing smoke browser tests pass (11 of 11).

### Remaining

- Real bank statement import or automatic bank confirmation (deliberately not
  built; verification stays manual).
- No virus scan on uploaded files. The type and size checks limit the risk,
  and files are only served back through authenticated routes.
- The backup scripts save the proof files with the database dump
  (`scripts/backup-proofs.sh`). The archive must be restored by hand, as
  shown in `docs/BACKUP_AND_RECOVERY_GUIDE.md`.
- Deploy or push has not been done and needs the owner's approval.

---

## CUSTOMER GALLERY AND ORDER SUBMISSION WORKFLOW (2026-12-19)

This section records the customer medicine gallery and order submission work.
The existing cart, checkout, order API and My Orders page were reused. No new
order API or duplicate order path was added. Nothing is deployed or pushed.

### Completed

1. **Gallery buttons** — two buttons sit at the bottom of the whole medicine
gallery, after every medicine card: **Change Order** (`/cart.html`) and
**Submit Order** (`/cart.html#checkout`). A line of text above them shows the
cart item count and total. The buttons are not inside any medicine card.
2. **Responsive styling** — the button bar wraps on small screens and the two
buttons become full width on mobile.
3. **Cart and checkout** — the cart page now has two numbered sections:
   1. Review your order (quantity + and −, Remove, automatic subtotal, delivery
   fee and grand total), and 2. Checkout (delivery form, payment methods and
   the **Submit Order** button, previously labelled Place order).
4. **Order submission** — the existing `POST /api/customer/orders` route checks
the form, the stock and the prices, saves the order, items and payment method,
and returns the order number. The same `client_reference` returns the first
order instead of making a second one. The page also blocks a second click.
5. **Order confirmation** — after a successful submit, My Orders shows a
confirmation message with the order number.
6. **My Orders** — each card shows the order number, order date, medicine names
and quantities, order status, payment method and payment status, delivery
address, delivery note and courier (when present), subtotal, delivery fee,
grand total, and for bank transfer the payment proof status. The customer order
list query now also returns `delivery_note`.
7. **Guide** — `docs/CUSTOMER_GUIDE.md` describes the two gallery buttons and
the Submit Order flow.

### Tests

- `tests/customer.ordering.test.js` (6 tests): empty cart refused, insufficient
stock refused with no order saved and no stock change, duplicate reference
creates one order, cash (pay at pickup) order saves method, delivery details,
items and totals, bank transfer order saves method and unpaid status, and an
incomplete delivery address is refused.
- `e2e/customer-order.spec.js` (4 browser tests): full flow Medicine Gallery →
Change Order → cart (plus, minus, remove, totals) → Submit Order → checkout →
Submit Order → My Orders confirmation with order number; empty cart; insufficient
stock at submit; bank transfer order with bank details and proof status field.
- Existing browser specs (`bank-transfer`, `smoke`, `expanded`,
`returns-lowstock`) and backend order, bank transfer phase 2 and offline sync
tests were run again.

### Remaining

- Delivery fee is still 0 (free). The summary shows the delivery fee line, but
no delivery fee rule exists in settings yet.
- Payment proof upload is still done on My Orders after the order is submitted,
  not on the checkout page. (Moved to checkout in the section below.)

---

## DELIVERY FEE SETTINGS AND CHECKOUT PAYMENT PROOF (2026-12-19)

This section records the code review, delivery fee settings and the bank
transfer proof upload at checkout. Existing features were kept. No new table
or duplicate order API was added. Nothing is deployed or pushed.

### Code review findings fixed

1. `orderService.listMine` did not return `delivery_note`, so My Orders could
   not show the delivery note. Added to the query.
2. The settings update had a redundant `vat_registered ? vatRate : vatRate`
   expression. Simplified.
3. The My Orders order card HTML had a misplaced closing `</div>` that put the
   bank block outside the card element. Fixed.
4. The order submit route now has an 8 MB JSON limit only for
   `POST /api/customer/orders`, so a Base64 proof of up to 5 MB can travel with
   the order. Every other route stays at 200 KB. The proof service still
   checks the real file bytes and the 5 MB size.
5. Reviewed permissions: settings remain owner/admin only
   (`settings.manage`); proof upload stays customer-only for the owning
   customer; staff proof review needs `orders.review`. Tests cover these.

### Delivery fee settings

- New migration `013_delivery_settings.sql` adds to `pharmacy_settings`:
  `delivery_enabled` (default 1), `delivery_fee` (default 0.00),
  `free_delivery_threshold` (default NULL) and `min_order_amount`
  (default 0.00), with CHECK constraints for non-negative values.
- The Settings page has a **Delivery settings** card: enable or disable
  delivery, standard delivery fee, free delivery above an amount, minimum
  order amount. The owner saves them with the existing settings API.
- `settingsService.deliverySettings()` and `calculateDeliveryFee()` are the
  single fee rule. The customer payment-config endpoint returns the delivery
  settings. Checkout shows subtotal, delivery fee, free-delivery note and
  grand total, and updates them when quantities change.
- `createOrder` reads the settings row inside the order flow, refuses an
  order below the minimum amount (`below_minimum_order`), refuses online and
  bank transfer orders when delivery is disabled (`delivery_disabled`, pickup
  only), and calculates the fee itself. Any `delivery_fee` or `total` sent by
  the browser is ignored. Tests prove tampering has no effect.

### Payment proof at checkout

- `POST /api/customer/orders` accepts optional `bank_reference`,
  `proof_amount`, `proof_filename` and `proof_file` (Base64) only for bank
transfer. Other payment methods with proof fields are refused.
- The real bytes are checked by `proofFileService` (JPG, JPEG, PNG or PDF,
  5 MB limit, extension must match the bytes). The file is saved under a
  random name in `backend/uploads/proofs` before the transaction, and removed
  if the order fails or is a duplicate.
- The order and proof row are saved in one transaction. The order gets
  `payment_status = pending_verification`, the proof is linked to the order
  and customer, and a history row is written.
- Checkout shows the bank name, account name, account number, branch and
  instructions from owner settings; the reference, amount and file fields
  appear only when Bank transfer is selected. Uploading a proof at checkout is
  optional; the My Orders upload form still works, including after a
  rejection. A repeated submit with the same `client_reference` returns the
  first order and keeps one proof file.
- After submit, the confirmation message and My Orders show the proof status
  and the order number.

### Tests

- `tests/delivery.settings.test.js` (3 tests): save/validate delivery
  settings and permissions; fee, free threshold, minimum order and ignored
  browser fee; delivery disabled allows pickup only with no fee.
- `tests/checkout.proof.test.js` (5 tests): real PNG and PDF proof with the
  order, order-to-proof link and pending verification; fake, wrong type,
  missing file/reference and oversized files refused with no order or file;
  proof refused for cash; duplicate submit keeps one proof; sign-in and
  role separation.
- `e2e/delivery-checkout.spec.js` (3 browser tests): owner saves delivery
  settings in Settings and sees the values after reload; checkout fee, free
  delivery and grand total; delivery disabled pickup-only checkout; bank
  transfer checkout with bank details, fake proof refusal and real proof
  upload linked to the order and visible to staff.
- Existing backend order, proof upload, bank transfer, offline sync and
  settings tests and the full browser suite were run again.

### Remaining

- Delivery fee is a single standard fee; there are no zones or per-area fees.
- Delivery enabled is a single switch: when it is off, only pay at pickup is
  accepted. There is no separate customer choice between delivery and pickup
  while delivery is on.
- VAT is still calculated on the medicine subtotal only, not on the delivery
  fee.
- Deploy or push has not been done and needs the owner's approval.

---

## CUSTOMER DASHBOARD POPUP, BANK RECEIPT WITH ORDER AND ALL ORDERS (2026-12-20)

This section records the customer dashboard rebuild. The existing cart,
checkout, order API and My Orders pages were kept. No new order table or
duplicate order API was added. Nothing is deployed or pushed.

### Completed

1. **Clean customer header** — the top bar no longer shows Shopping Cart or
   My Orders links. It shows the pharmacy name, the customer name chip and
   Sign out.
2. **Bottom gallery actions** — the action bar stays at the bottom of the
   medicine gallery, after every medicine card. It shows the cart item count
   and subtotal and has three buttons: **Review Cart**, **Submit Order** and
   **All Orders**.
3. **Floating cart button** — a Cart button at the bottom corner shows the
   item count and subtotal. It opens the cart popup from anywhere in the
   gallery, so the customer does not need to scroll back to the bottom.
4. **Cart and checkout popup** — one popup over the gallery with two steps:
   review the order (quantity controls, remove, subtotal, delivery fee,
   grand total, free delivery note and minimum order note) and checkout
   (delivery address, payment methods, bank details and bank receipt).
5. **Bank transfer in the dashboard** — Bank transfer is a payment choice in
   the popup. When the owner has saved bank details, the popup shows the real
   bank name, account name, account number, branch and instructions.
6. **Bank receipt required with the order** — for Bank transfer the customer
   must enter the bank reference and attach a real bank receipt (JPG, JPEG,
   PNG or PDF, 5 MB or less). Without the receipt the order is not sent. The
   order and receipt go to the API together, so the cashier and admin receive
   the proof with the order and the payment status becomes pending
   verification. The transferred amount is filled from the server grand total
   and can be changed.
7. **Submit and confirmation** — Submit Order sends the order, clears the
   cart and opens the All Orders popup with the order number and, for bank
   transfer, the message that the payment proof was received and is waiting
   for pharmacy verification. Duplicate submit protection and the offline
   queue stay as before.
8. **All Orders popup** — shows every order with items, totals, delivery
   address, note, courier, order and payment badges, bank proof status, file
   link, Pay now, Cancel order and re-upload proof after rejection. Refresh,
   offline cached orders and the offline waiting list are included.
9. **Standalone pages kept** — `cart.html` and `my-orders.html` still work
   and are linked from the popups. The existing bank proof flow on My Orders
   still works for older unpaid orders.

### Tests

- Updated `e2e/customer-order.spec.js` to the popup flow, including the bank
  transfer test that proves the order is refused without the receipt and
  saved with a real receipt, pending verification.
- Updated `e2e/delivery-checkout.spec.js` to the popup flow (delivery fee,
  free delivery, delivery disabled pickup-only, bank proof refusal and real
  upload).
- Full browser suite run: 28 passed, 0 failed. The existing bank-transfer
  upload spec, smoke and expanded specs still pass. The run also found and
  fixed a staff page router race: a slow Dashboard load could overwrite the
  page the user opened after it (`frontend/js/app.js` now gives each render
  its own panel).

### Remaining

- The dashboard popup requires the receipt for bank transfer; the server
  still accepts a bank order without proof from older clients so the My
  Orders upload flow stays usable. The owner should also use the standalone
  checkout only on trusted devices if this rule must be enforced everywhere.
- No visual review by eye of the new popups; browser tests checked behaviour.

## CUSTOMER DASHBOARD REDESIGN, DELIVERY/PICKUP, TRACKING AND STAFF ORDER NOTIFICATIONS (2026-12-20)

### What changed

- **Dashboard (`frontend/customer-dashboard.html`, `frontend/js/customer-dashboard.js`, `frontend/css/style.css`)**: gallery-first layout. The account card moved to a **My Profile** popup. Cards show photo, name, generic name, strength, dosage form, category, price and stock; search and category filter work on the loaded catalogue. The cart popup has medicine photos, quantity controls, remove, subtotal, VAT included, delivery fee, grand total, **Continue Shopping** and **Proceed to Checkout**. Checkout has a delivery or pickup choice, prefilled customer information, an order summary, bank details from Settings with the exact amount, receipt preview and replace (JPG/JPEG/PNG/PDF, 5 MB), and validation messages. **All Orders** is at the bottom of the gallery; each order card shows the order stage, tracker and **Track order** view (progress steps, payment, delivery, courier, proof status, history). The orders list refreshes while the popup stays open.
- **Backend**: migration `014_order_fulfillment.sql` adds `orders.fulfillment` (delivery/pickup, default delivery). Pickup needs no address and pays no delivery fee; the server still sets every price, fee and total from the settings row. `orderService` adds the customer stage (`customer_status`: pending payment, payment verification, payment approved, preparing, ready, out for delivery, delivered, cancelled, rejected, payment rejected), includes the proof list and file flags in the order detail, and blocks a second payment approval once an order is paid. `payment-config` also returns the VAT rate and pharmacy name/address. Receipts are still JPG/JPEG/PNG/PDF only, checked from the bytes, stored outside the public folder, max 5 MB, and only the owning customer or staff with `orders.review` can read them.
- **Staff notifications and orders (`backend/services/notificationService.js`, `frontend/js/views/notifications.js`, `frontend/js/views/orders.js`)**: new order notices and bank receipt verification notices with counts; an Orders tab in Notifications. The orders screen shows the proof status, pending verification count, customer details, receipt preview, **Approve payment** (with confirmation) and **Reject payment** (a rejection reason is required and shown to the customer). Duplicate approval is blocked on the server.
- **Shared UI (`frontend/js/ui.js`, `frontend/js/my-orders.js`)**: customer stage badges and the order progress tracker; the legacy My Orders page shows the same stage and tracker.

### Tests

- Backend: targeted run of 7 existing order/delivery/notification test files = 56 passed; new `tests/customer.workflow.test.js` = 3 passed (pickup, full bank receipt flow with notifications, rejection, resubmission, duplicate verification guard, tracking stages; payment config with bank/VAT/pharmacy facts).
- Browser: full Playwright suite = 29 passed, 0 failed. New `e2e/customer-redesign.spec.js` covers the full journey: gallery with real photo, category filter and search, profile popup, cart popup quantity/totals, Continue Shopping, delivery/pickup fee change, prefilled checkout, bank details and exact amount, receipt preview and replace, submit with receipt, staff notification, staff receipt review, rejection reason, corrected proof, payment approval, preparation, dispatch with courier, delivery, customer status and tracking view, All Orders at the bottom of the gallery. Updated the older specs for the new status label and the approve confirmation.
- Test data: `e2e/global-setup.js` creates one customer for the new journey so the shared registration rate limit is not spent.

### Remaining

- Cashier role keeps the existing permission model: only staff with `orders.review` (owner/admin) review online orders and receipts. Cashier accounts receive the Notifications count but cannot open Customer orders unless the owner grants that permission in the existing role settings.
- Discounts are not part of the current database or settings, so checkout shows VAT (when registered) and delivery fee only; no discount value was invented.
- No eye review of the mobile layout; browser tests checked the desktop flow and responsive CSS rules were added.

## CASHIER RECEIPT REVIEW, CUSTOMER NOTIFICATIONS AND RESPONSIVE CUSTOMER DASHBOARD (2026-12-20)

### What changed

- **Cashier access (`backend/database/migrations/015_cashier_order_review.sql`)**: the `cashier` role now has the existing `orders.review` permission (owner and pharmacist keep it). The routes stay behind the same permission check on the server; receipt files stay outside the public folder and are served only to the owning customer or staff with `orders.review`. A cashier who lacks the permission (or an anonymous request) still gets 401/403.
- **Receipt review (`frontend/js/views/orders.js`, existing)**: the cashier opens **Customer orders** from the menu, sees the order with customer name, phone, address or pickup, items, total, bank reference, transferred amount, date and the receipt preview and file link. **Approve payment** asks for confirmation; **Reject payment** requires a reason. Buttons are disabled while a request runs. The server blocks duplicate review: the same proof returns 409 `already_reviewed`, and a paid order refuses a new proof with 409 `already_paid`.
- **Automatic customer notifications (`backend/services/orderService.js`, new `customerNotificationController.js` and `/api/customer/notifications` routes)**: the existing `notifications` table stores notices for the owning customer only. Notices are added on order received (with receipt if sent with the order), receipt received, payment approved, payment rejected with the cashier reason, and each staff order stage change. The customer reads only their own list, sees an unread count, and marks them read (single or all).
- **Dashboard notifications (`frontend/customer-dashboard.html`, `frontend/js/customer-dashboard.js`, `frontend/css/style.css`)**: a **Notifications** button with an unread badge in the top bar opens a popup with the notices. The page checks every 30 seconds, shows a toast for a new notice and refreshes the open order list, so payment status changes appear without a manual reload. Opening the popup marks notices as read.
- **Responsive layout fixes (`frontend/css/style.css`, dashboard JS)**:
  - Cart lines and order lines stack into labelled cards on phones instead of clipping a wide table.
  - The order tracker shows as a 3 × 2 grid on phones (6 steps fit without overflow); the progress history and tracking modal stack cleanly.
  - The tracking modal and confirmation dialogs use near-full width on phones, larger close and footer buttons and single-column summary cards.
  - The floating cart button moves away while the bottom **Your order** bar is on screen, so it no longer covers the bar buttons.
  - Toasts sit below popups and modals, so they no longer cover totals or Submit Order on phones.
  - Buttons in the customer pages have larger tap targets on phones; receipt rows and notices in the order card and tracking modal wrap as blocks instead of squeezed flex columns; the cart popup uses a full-height bottom sheet on phones.

### Tests

- Backend: new `tests/cashier.review.test.js` passes (cashier previews the receipt file, rejects with a reason, customer gets the reason, corrected proof approved, payment becomes paid, duplicate verification returns 409, paid order refuses a new proof, customer notifications are private and can be marked read, anonymous access is 401). Updated `tests/orders.test.js`, `tests/proof.upload.test.js` and `tests/bank.transfer.phase2.test.js` for cashier access (31 passed, 0 failed in that run). Re-ran the order/customer create files after the final notification change: 18 passed, 0 failed.
- Browser: new `e2e/cashier-review.spec.js` covers the cashier journey in the UI (notification, order list, receipt preview, customer details, reject with reason, customer notification, resubmit, approve, no second approve button, duplicate refused by the server, customer sees Paid and the approval notice, anonymous receipt request 401). New `e2e/customer-responsive.spec.js` runs the customer dashboard flow on desktop 1280 × 800, tablet 820 × 1180, phone 390 × 844 and small phone 360 × 640 and checks: no page horizontal overflow, cards and buttons inside the screen, tap target sizes, notifications and profile popups, cart popup quantity and totals, pickup/delivery totals, bank details and exact amount, receipt preview, order submit on phone, orders popup and tracking modal fit, and receipt row width. Updated `e2e/bank-transfer.spec.js` for the cashier's new access and `e2e/returns-lowstock.spec.js` to search for a new medicine when the catalog has more than one page. Full Playwright suite: 31 passed, 0 failed (3.8 minutes).

### Remaining

- Visual check by screenshot was done on desktop, tablet, phone 390 × 844 and phone 360 × 640 screenshots of the dashboard, cart, checkout, All Orders and tracking views. It was not checked on real phone hardware or in Safari/Firefox (Playwright Chromium only).
- Cashier permission is granted to the `cashier` role as a whole. To remove it from a cashier, the owner must change the role permission in the database; there is no per-user permission screen.
- The customer notification popup shows the newest 30 notices; older notices stay in the database but are not listed.
