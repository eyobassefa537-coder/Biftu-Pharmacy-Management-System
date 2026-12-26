# User guide

Start here. This page explains the whole system in plain words.

## The idea

Biftu Pharmacy keeps one record of stock, sales, suppliers and money. When
medicine comes in, stock goes up. When it is sold, stock goes down in the
same database action that saves the sale. No screen needs a second entry.

## The menu

| Menu | What it is for |
| --- | --- |
| Dashboard | today's money, stock warnings and quick actions |
| Medicines | the catalogue, prices and images |
| New Sale | the point of sale |
| Sales History | receipts, cancellations |
| Returns | returned medicine and refunds |
| Inventory | stock levels, expiry and alerts |
| Stock Movements | every stock change with its reason |
| Suppliers | who you buy from |
| Purchases | draft and received stock, supplier payment |
| Reports | printable business reports |
| Sales Analytics | graphs, best sellers, growth, VAT and profit |
| Customers | portal accounts and their purchase history |
| Notifications | what needs attention now |
| Settings | shop facts, TIN, VAT, receipt text |
| Staff Accounts | staff logins and roles |
| My Account | your password, sessions and security |

A role sees only the pages it may use.

## First use

1. The owner opens the application and creates the first account.
2. The owner fills **Settings**: name, address, phone, TIN, VAT and receipt
   text. The real values come from the pharmacy owner, not from the software.
3. The owner adds staff accounts.
4. Add suppliers and medicines, then receive the first purchase.

## Daily work

1. Sign in and check the notification bell.
2. Sell at **New Sale**. Print or keep the receipt.
3. Receive new purchases when the goods arrive.
4. Take returns at **Returns**.
5. At the end of the day, open **Reports** and print the sales report, or
   open **Sales Analytics** for the graphs.

## Money rules

- **Revenue** is money taken for medicine, after refunds.
- **VAT** is inside the price when the pharmacy is registered. It belongs to
  the tax office, not to the pharmacy.
- **Profit** is revenue minus VAT minus the cost of the medicine sold.
- A cancelled sale is not counted. A refund lowers revenue and profit.
- The cost of a returned item that went back on the shelf is removed from the
  cost of goods.

## Logout

Use **Logout** at the very bottom of the sidebar, or the top-right profile
menu. Both close the session, clear the cookie and return to the sign-in page.

## Safety

- The system never makes up a TIN, a VAT rate or an address.
- Expired medicine cannot be sold.
- Stock cannot go below zero.
- Every important action is written to the audit log.

## More detail

- Owner: `ADMIN_GUIDE.md`
- Staff: `STAFF_GUIDE.md`
- Customer: `CUSTOMER_GUIDE.md`
- Install: `LOCAL_SETUP_GUIDE.md`
- Database: `DATABASE_GUIDE.md`
- Backup: `BACKUP_AND_RECOVERY_GUIDE.md`
