# Project completion report

Biftu Pharmacy Management System — local build
Date: 14 December 2026

## 1. What was completed in this final task

### Logout and security

- **Logout at the bottom of the sidebar**, below every navigation item, with
  an icon and the text "Logout".
- **Logout in the top-right profile menu**, with the user name and role.
- Both call `POST /api/auth/logout`: the session row is destroyed, the cookie
  is cleared and the browser returns to the sign-in page.
- A protected page cannot be opened after logout.
- Customer logout stays separate (own route, own cookie).
- **2FA attempt limit**: a wrong code, a missing sign-in or an expired
  sign-in is counted per IP. After 10 failures in 15 minutes the code step is
  blocked for 15 minutes.
- **Sale note limit**: 500 characters, checked in the route and capped again
  in the service, with a note field and a counter on the POS screen.
- **Image fallback**: a broken or deleted medicine image shows the
  placeholder. The inline `onerror` was replaced by a script listener that
  the Content-Security-Policy allows.

### Customers

- Staff screen with search, active filter, purchase count, total spent and
  pagination.
- One customer popup with contact facts and the last 50 sales.
- `customers.view` permission; cashiers get 403; every view is written to
  the audit log; the password hash is never selected.

### Settings, VAT and TIN

- Settings screen: name, address, phone, email, currency (ETB), expiry
  warning days, TIN, VAT status, VAT rate, receipt header and footer.
- TIN: 9 to 15 digits, checked; never invented; optional.
- VAT: off by default; the rate is set by the owner; no rate is assumed.
- VAT on a sale is stored on the sale (`vat_rate`, `vat_amount`), so an old
  receipt never changes.
- The selling price includes VAT; the receipt shows net, VAT and total
  separately.
- VAT is never part of profit.

### Notifications

- Page and top-bar bell with a live count.
- Low stock, out of stock, near expiry, expired, draft purchases, recent
  inventory changes, failed sign-ins, locked accounts and security changes.
- Every notice has an action button. Notices come from live data, so they
  clear when the problem is fixed.

### Sales analytics and reports

- New screen `#analytics` under Reports, for roles with `reports.view`.
- Filters: today, week, month, year, custom range; category; payment method;
  staff (finance roles); medicine search; Top 10 / 20 / 50 / All.
- Summary cards: net revenue, profit, VAT, cost, transactions, growth against
  the previous equal period.
- Best-seller bar chart with hover tooltips and a click-through detail popup:
  image, generic and brand name, category, strength, form, quantity,
  revenue, sales, profit, VAT, growth, stock, low-stock flag, batches,
  expiry and recent sales.
- Sales trend line chart with daily, weekly, monthly and yearly grouping.
- Growing, declining and new-seller lists.
- Slow-moving and no-sales reports.
- Revenue, VAT, cost and profit by period, and VAT by rate.
- CSV export and print.
- Backend rules: cancelled sales excluded, refunds spread over the sale lines,
  the sale's own VAT rate used, transaction count counted once, cost of a
  restocked return removed.

### Purchases and suppliers

- **Draft** purchase: paper only, no stock.
- **Receive** confirms the goods once, in one transaction with batches and
  stock movements.
- Supplier payment: amount, method, unpaid/partial/paid, unpaid balance in the
  purchase list.
- The purchase form can create a supplier in the existing supplier screen.

### Documentation

See `docs/IMPLEMENTATION_STATUS.md` for the list. All 13 requested documents
exist.

## 2. Already working before this task

Sign-in, sessions, roles and permissions, two-factor sign-in, medicines,
batches, FEFO, stock movements, POS, receipts, cancellations, returns and
refunds, suppliers, purchases, reports, inventory valuation, staff accounts,
customer portal, audit log, migrations, backups.

Nothing of it was rebuilt. The previous test suites still pass unchanged.

## 3. Bugs found and fixed

- 2FA failures were not counted when the half sign-in was missing.
- `/api/customers` was mounted without the staff session because the session
  skip matched any path starting with `/customer`.
- A received draft purchase passed no quantity to the batch writer.
- The notification query used a column name that does not exist.
- Analytics cost ignored the batch cost and the restocked-return credit.
- Test settings leaked between test files; the test database now restores the
  settings row after each test.

## 4. Test results

- Backend: **157 passed, 0 failed** (`node --test --test-concurrency=1 ../tests/`).
- Browser (Chrome, Playwright): **19 passed, 0 failed**.
- New backend tests: 14. New browser tests: 3.
- Details: `docs/TESTING_REPORT.md`.

## 5. Database verification

- Migration 009 applied to `biftu_pharmacy` and `biftu_pharmacy_test`.
- Additive only: no column removed, no existing row changed.
- Existing sales keep `vat_amount = 0` and behave as before.
- Backup works: `bash scripts/dev-db.sh backup`.

## 6. Reports and graph verification

The analytics tests create real sales and compare the API with hand-checked
numbers (revenue 350, 2 transactions, 4 items, cost 240, profit 110). A refund
test checks revenue 115, refunds 115, cost 60, profit 55. The browser test
checks that the chart, the trend and the summary render without a page error.

## 7. VAT and TIN status

- Configurable and tested.
- Default: VAT off, rate 0, TIN empty.
- The pharmacy owner must provide: VAT registration, the rate and the TIN.
- The build treats shelf prices as VAT-inclusive. If the owner's prices
  exclude VAT, the calculation must be changed — this is a client decision,
  not a safe assumption to make in code.

## 8. Documentation completed

1. `README.md` (updated)
2. `docs/PROJECT_REQUIREMENTS.md`
3. `docs/PROJECT_AUDIT.md` (previous audit, kept)
4. `docs/IMPLEMENTATION_STATUS.md`
5. `docs/LOCAL_SETUP_GUIDE.md`
6. `docs/DATABASE_GUIDE.md`
7. `docs/ADMIN_GUIDE.md`
8. `docs/STAFF_GUIDE.md`
9. `docs/CUSTOMER_GUIDE.md`
10. `docs/USER_GUIDE.md`
11. `docs/TESTING_REPORT.md`
12. `docs/BACKUP_AND_RECOVERY_GUIDE.md`
13. `docs/PROJECT_COMPLETION_REPORT.md` (this file)

Also updated: `docs/api.md`, and the earlier `docs/install.md`,
`docs/database.md`, `docs/code-review.md` stay valid.

## 9. Remaining client decisions

1. Is the pharmacy VAT registered? Which rate?
2. The real TIN.
3. Are the shelf prices VAT-inclusive or exclusive?
4. The legal receipt wording for the tax office.
5. The real phone, email and address for receipts.

## 10. Remaining limitations

- No online ordering or customer checkout; the customer portal is read-only.
- No customer credit ledger.
- Counter sales are not linked to a customer account, so a customer's
  purchase history is often empty.
- No SMS or email notifications.
- The rate limit lives in one server process. One instance is enough for one
  pharmacy; more instances would need a shared store.

## 11. Completion percentage

**Method.** The original audit counted 122 requirement items. This task added
5 new sections (customers, settings, notifications, VAT/TIN, sales
analytics). The checklist below uses 72 concrete, verifiable points taken
from the 14 phases of this task. A point that is fully done and tested counts
1. A point that works but is not automated-tested, or only partly done,
counts 0.5.

| Group | Points | Done | Notes |
| --- | --- | --- | --- |
| Phase 1: audit fixes (logout, image, 2FA, note) | 8 | 8 | |
| Phase 2: customers, settings, notifications | 22 | 21.5 | counter sales not linked to a customer |
| Phase 3: VAT and TIN | 12 | 12 | client facts still needed |
| Phase 4: analytics and reports | 30 | 28 | no status filter in the chart; yearly table only in analytics; CSV not automated-tested |
| **Total** | **72** | **69.5** | |

69.5 / 72 = **96.5%** of the local, software-only requirement set.

By the audit weighting (features 50%, testing 20%, documentation 15%,
deployment 10%, hosting 5%):

- features 96.5% × 50 = 48.25
- testing 94% × 20 = 18.8 (two suites pass; a few paths are manual only)
- documentation 100% × 15 = 15
- local deployment 100% × 10 = 10
- hosting 0% × 5 = 0 (deliberately not done, as instructed)

**Weighted local score: about 92%.** The 8% is the client business facts
(counted as waiting, not as software), the few manual-only paths, and online
hosting, which the client said not to do. Do not read this as 100%: the
owner's VAT/TIN decision and the price-tax rule must be confirmed first.

## 12. How to start it locally

```bash
cd "/c/Users/hp/Desktop/Biftu pharmacy system"
bash scripts/dev-db.sh start
npm start
```

Or double-click **Start Biftu Pharmacy.cmd** and open
`http://127.0.0.1:4000`.

Stop with **Stop Biftu Pharmacy.cmd** or `bash scripts/dev-db.sh stop`.

Tests:

```bash
cd backend && node --test --test-concurrency=1 ../tests/
npx playwright test
```
