# Testing report

Date: 14 December 2026
Computer: local Windows machine, development database in `.localdb/`

## Result

| Suite | Command | Result |
| --- | --- | --- |
| Backend (API, database, permissions) | `cd backend && node --test --test-concurrency=1 ../tests/` | **157 passed, 0 failed** |
| Browser (Chrome, Playwright) | `npx playwright test` | **19 passed, 0 failed** |

Both suites ran against `biftu_pharmacy_test`, never the development
database.

## New tests added in this work

`tests/final.features.test.js` (14 tests):

1. Settings: the owner reads the shop facts.
2. Settings: a non-digit TIN is refused; a valid format is stored.
3. Settings: VAT cannot be turned on without a rate; a rate is stored.
4. Settings: a cashier cannot read or change settings.
5. A sale stores the VAT of the moment; VAT off means no VAT; an old sale
   keeps its VAT after the settings change.
6. A sale note over 500 characters is refused; a normal note is kept.
7. A draft purchase adds no stock; receive adds it once; a second receive
   adds nothing.
8. Purchase payment is recorded and the unpaid balance appears in the list.
9. Staff with `customers.view` read customers; a cashier gets 403.
10. Customer records need a signed-in staff member (401).
11. Sales analytics matches the test sales: revenue, transactions, quantity,
    cost, profit, share and stock; the medicine detail, no-sales, slow-moving
    and profit endpoints.
12. A refund lowers analytics revenue, cost and profit.
13. Analytics needs `reports.view`.
14. Notifications show low stock and a pending draft purchase, with counts.

`tests/rateLimit.test.js` gained:

- Wrong 2FA codes are limited per IP: the 11th try is `429`, and recovery
  codes are blocked by the same counter.

Browser tests gained:

- Logout from the sidebar bottom (below every navigation link) and from the
  profile menu; a protected page cannot be opened after each.
- A failed medicine image shows the placeholder (no broken icon).
- Analytics, customers, notifications and settings pages open with no page
  error and no failed API request; the analytics chart, trend and summary
  render; the settings page shows name and ETB.

## Fixed during this work

| Bug | Fix |
| --- | --- |
| 2FA counter did not count a try when the half sign-in was missing | the whole step is counted; the counter resets on success |
| `/api/customers` had no staff session | the session skip now matches only `/api/customer` and `/api/customer/...` |
| Receiving a draft passed no quantity to the batch writer | the ordered quantity is passed as the received quantity |
| Notifications read `login_activity.username` | the real column is `username_tried` |
| Analytics profit was calculated from the catalog cost only | cost comes from the batch cost, and restocked returns lower it |
| Test settings leaked between tests | the test database restores the settings row after each test |

## Not covered by an automated test

- CSV export (checked by hand in the browser code path only).
- Printing a receipt when VAT is on (the receipt content is built from the
  stored sale, and the VAT test covers the numbers).
- Editing received quantities in the purchase dialog.
- The bell count refresh after a sale on the same page.

## What the tests do not prove

The tests use test data. They do not prove the pharmacy's real VAT status,
TIN, address or legal receipt wording. Those need the owner's information.
