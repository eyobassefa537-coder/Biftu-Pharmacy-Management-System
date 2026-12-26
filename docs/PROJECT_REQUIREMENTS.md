# Biftu Pharmacy Management System — Requirements

This file lists what the system must do. The original 27-section client
specification is the source. The items added later (logout, VAT, TIN, sales
analytics, customer screen, settings, notifications) are marked **NEW**.

## 1. Users and access

- Owner (super admin), pharmacist, cashier and inventory manager roles.
- One permission set per role, checked on the server for every action.
- First owner is created once on a fresh installation; no default password.
- Account enable/disable, password policy, forced first password change.
- Two-factor authentication with an authenticator app and recovery codes.
- Idle session timeout, one session list, audit log.

## 2. Logout (NEW)

- Logout at the bottom of the sidebar, below all navigation items, with an
  icon and the text "Logout".
- Logout in the top-right profile menu.
- Both call the backend logout: the session row is destroyed, the cookie is
  cleared, and the browser goes back to the sign-in page.
- A protected page cannot be opened after logout.
- Customer logout is separate and uses its own cookie.

## 3. Medicines and inventory

- Add, edit, view, search and disable medicines.
- Generic name, brand name, category, strength, dosage form, manufacturer.
- Purchase price, selling price, unit, barcode, minimum stock level.
- Batches with batch number, expiry date and quantity.
- FEFO: the earliest expiry is sold first. An expired batch is never sold.
- Stock can never become negative.
- Stock adjustments and stock-in with a reason, all in the movement log.
- Inventory valuation at cost and at retail.
- Expiry and low-stock alerts.
- Medicine image with a real photo when it matches, otherwise a generated
  label card. A missing file shows the placeholder, never a broken icon.

## 4. Suppliers and purchases

- Supplier records with contact and business details.
- Purchase with supplier, invoice number, multiple items, batch numbers,
  expiry dates, costs and prices.
- Save as draft: no stock moves.
- Confirm receipt: stock is added once, in one transaction.
- Supplier payment: amount paid, method, paid or unpaid balance.
- Purchase history and stock movements linked to the purchase.

## 5. Point of sale, sales and receipts

- Search medicines, see images, add and remove cart lines, set quantities.
- Discount, payment method, optional note (maximum 500 characters).
- Stock is deducted in the same transaction that writes the sale.
- One reference per checkout: a second submit never deducts stock again.
- Receipt: pharmacy name, address, phone, TIN, receipt number, date, staff,
  items, quantity, unit price, subtotal, discount, VAT when on, total,
  payment method.
- Cancel a sale: stock returns to the same batches, and only when the sale
  has no return.
- Returns: reason, condition, refund method, stock back only when sellable.
  Damaged medicine is refunded but not restocked.

## 6. VAT and TIN (NEW)

- The owner decides whether the pharmacy is VAT registered.
- An authorised administrator sets the VAT rate. The code does not assume a
  rate and does not hardcode one.
- When VAT is on, the selling price includes VAT. The receipt shows the net
  amount, the VAT and the total separately.
- VAT is never counted as profit.
- Each sale stores its own rate and VAT amount, so a later settings change
  does not change an old receipt.
- When VAT is off, no VAT is charged or shown.
- A TIN field, shown on receipts and documents when it is set.
- The TIN format is checked (9 to 15 digits); the value is never invented.
- A missing TIN does not stop local work or testing.

## 7. Reports and sales analytics (NEW)

- Daily, weekly, monthly and yearly sales reports.
- Medicine sales performance, best sellers, slow-moving medicines and
  medicines with no sales.
- Revenue, VAT, cost and profit, kept apart.
- Inventory valuation, low stock, out of stock, expiry, purchases, returns.
- Graphs for best-selling medicines with today, this week, this month, this
  year and a custom range.
- Top 10, top 20, top 50 or all medicines; search and category filters.
- Hover tooltip with sales facts; click opens the medicine detail popup.
- Growth compared with the previous period; daily, weekly, monthly and yearly
  trend.
- CSV export and print.
- Filters: date range, medicine, category, staff (where authorised) and
  payment method.
- Cancelled sales are not counted, and refunds lower revenue and profit.

## 8. Customers (NEW)

- A separate customer sign-up, sign-in and dashboard.
- Staff screen to list and search customers and see one customer's purchase
  history.
- Only a role with `customers.view` may read customer records; every view is
  written to the audit log.
- A customer never sees another customer's data, staff pages, reports,
  suppliers or cost prices.

## 9. Settings and notifications (NEW)

- Settings page: name, address, phone, email, currency (ETB), TIN, VAT,
  expiry warning days, receipt header and footer.
- Notifications page: low stock, out of stock, near expiry, expired, pending
  purchases, recent inventory changes and security events.
- Each notice says what to do and links to the screen that fixes it.
- Notices come from live data, so they clear when the problem is fixed.

## 10. Security, data and operations

- Parameterised SQL, CSRF origin check, security headers, rate limits.
- Login and 2FA attempt limits with a cooldown.
- Sessions in the database, separate staff and customer scopes.
- Database backup and restore instructions.
- All work stays local. No hosting, no GitHub push, no deployment.

## Client decisions still needed

1. Is the pharmacy VAT registered? If yes, what rate?
2. The real TIN.
3. Whether the printed shelf prices include VAT or exclude it. This build
   treats them as VAT-inclusive, which is the usual retail rule.
4. Legal receipt wording required by the tax office.
