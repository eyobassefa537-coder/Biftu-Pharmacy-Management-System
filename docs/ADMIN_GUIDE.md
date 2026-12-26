# Administrator guide

This guide is for the pharmacy owner (the admin account).

## Sign in and sign out

1. Open `http://127.0.0.1:4000`.
2. Enter your username and password. If you use an authenticator app, enter
   the 6-digit code next.
3. To sign out, use **Logout** at the bottom of the sidebar, or the profile
   menu at the top right and then **Logout**. Both end the session at once.

After five wrong passwords the account locks for a time. A wrong 2FA code is
also counted, and ten wrong codes block the code step for 15 minutes.

## First steps after installation

1. **Settings**: enter the real pharmacy name, address and phone. Then the
   TIN, VAT status and VAT rate the owner has confirmed. Add the receipt
   footer.
2. **Staff accounts**: create one account per person. Give the smallest role
   that does the job.
3. **Suppliers** and **Medicines**: add the real supplier list and catalogue.
4. **Purchases**: receive the first stock. Stock rises only at the receive
   step.

## Settings: VAT and TIN

- The TIN is digits only, 9 to 15 digits. The system never makes one up.
- VAT is off by default. Turn it on only after the owner confirms the
  registration and the rate.
- Shelf prices are treated as VAT-inclusive. The receipt shows the net amount,
  the VAT and the total separately.
- Each sale keeps its own VAT, so a later change never changes an old receipt.

Ask the client for these facts before real use:

1. Is the pharmacy VAT registered?
2. Which VAT rate applies?
3. What is the TIN?
4. Does the tax office require special receipt wording?

## Sales analytics

Open **Sales Analytics** in the menu.

- Choose today, this week, this month, this year or a custom range.
- See net revenue, profit, VAT, cost, transactions and growth against the
  previous period.
- The bar chart shows the best sellers by revenue. Hover for a summary and
  click for the full medicine popup: image, names, category, quantity,
  revenue, sales, stock, batches, expiry and growth.
- Switch the trend between daily, weekly, monthly and yearly.
- **All medicines** shows every medicine with sales, with search, category,
  staff and payment filters, and Top 10 / Top 20 / Top 50 / All.
- **Slow and no sales** helps with ordering decisions.
- **VAT and profit** shows money by period and VAT by rate. VAT is never
  profit.
- **Export CSV** saves the current rows. **Print** prints the report.

Cancelled sales are not counted. Refunds lower revenue and profit.

## Customers

**Customers** lists the portal accounts. Search by name, phone or email and
open one record to see the purchase history. Only roles with
`customers.view` can open this page, and every view is written to the audit
log. Password hashes are never shown.

## Customer orders

Open **Orders** in the menu (roles with `orders.review`: owner and pharmacist).

- The list shows the order number, customer, date, delivery area, total,
  payment state and status. Filter by status, payment or search text.
- Press **View** to see the full delivery address (receiver, phone, city or
  town, area or woreda, address detail, delivery note), the items and the
  history.
- **Approve** checks stock again and takes it from the batches.
  **Reject** closes a pending order and takes no stock. **Delivered** closes
  an approved order. **Cancel** on an approved order puts the stock back.
- A paid online order cannot be rejected or cancelled here. Contact the
  customer about a refund first.
- An order is never approved automatically. The customer sees each change in
  **My Orders**.

### Online bank payment (Chapa)

Online payment is off until the pharmacy adds its own Chapa key in
`backend/.env` as `CHAPA_SECRET_KEY`, and the public address of the app as
`APP_BASE_URL`. Test keys start with `CHASECK_TEST` and move no real money.
Live keys come from the pharmacy's approved Chapa merchant account; Chapa
settles the money to the pharmacy bank account. Never share or commit the key.
When the key is empty the customer sees that online payment is not set up
and can choose pay at pickup instead.

## Notifications

The bell at the top and the **Notifications** page show:

- low stock and out-of-stock medicines
- near-expiry and expired batches
- draft purchases that are not received
- recent stock adjustments and disposals
- failed sign-ins, locked accounts and security changes

Each notice has an action button. A notice goes away when the problem is
fixed, because the list is read from live data.

## Staff accounts

- Create an account with a strong temporary password.
- The person must change it at the first sign-in.
- Disable an account at once when a person leaves.
- The last active owner cannot be demoted or disabled.

## Reports

**Reports** prints inventory, low stock, out of stock, expiry, movements,
sales, purchases and inventory valuation. **Sales Analytics** adds the graphs
and the medicine-level detail.

## Backup

Run a backup before any large change:

```bash
bash scripts/dev-db.sh backup
```

Read `docs/BACKUP_AND_RECOVERY_GUIDE.md` before you restore.

## Recover a lost administrator username or password

Use this only on the computer that runs the pharmacy server.

1. Open a terminal in the `backend` folder.
2. List the owner accounts (no passwords are shown):
   `npm run owner:password -- --list`
3. Start recovery:
   `npm run owner:password`
4. Type the current owner username when asked.
5. Type a new username, or press Enter to keep the current one.
6. Type the new password twice. Characters are not shown.
7. If the account uses two-factor authentication, answer `yes` to turn it off.
8. Open `http://127.0.0.1:4000` and sign in with the new username and password.
9. Change the password again from the account page if you want.

The tool stores only a bcrypt hash. It never prints or saves the password.
It unlocks the account, clears failed login counts, removes old sessions and writes an audit log entry.
It does not create a new account and does not delete business records.
