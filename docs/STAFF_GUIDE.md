# Staff guide

## Roles in plain words

| Role | Does |
| --- | --- |
| Owner | everything, including staff accounts and settings |
| Pharmacist | medicines, stock, sales, returns, reports, customers; no staff or settings |
| Cashier | sells medicine and reads sales; no stock adjustment, no reports |
| Inventory manager | stock, batches, purchases, suppliers, stock reports |

The server checks every action. If a button is missing, the role does not
have that permission.

## Start and end of the day

1. Sign in at `http://127.0.0.1:4000`.
2. Check the **Notifications** bell. Fix the red notices first: out of stock,
   expired stock, a draft purchase that should be received.
3. To sign out, use **Logout** at the bottom of the sidebar, or the profile
   menu at the top right. Never leave a signed-in screen alone.

## Sell medicine (POS)

1. Open **New Sale**.
2. Search by name, generic name, brand or code.
3. Click the medicine. Check the image and the stock, set the quantity, then
   **Add to cart**.
4. Change a quantity with the + and - buttons, or remove the line.
5. Add a discount if the owner allows it. Add a short note if you need one
   (500 characters at most).
6. Choose the payment method and press **Complete sale**.
7. The stock update window shows the new stock and any reorder warning. Print
   the receipt.

The shelf price includes VAT when the pharmacy is VAT registered. The receipt
shows the VAT part separately.

If the connection drops after **Complete sale**, the same checkout cannot
deduct stock twice. Check the sales list before you try again.

## Return medicine

1. Open **Returns**.
2. Find the original receipt.
3. Choose the lines and the quantity.
4. Give the reason and the condition.
5. Sellable medicine goes back to stock. Damaged medicine is refunded but not
   put back on the shelf.

A sale with a return cannot be cancelled. Handle the return instead.

## Receive a purchase

1. Open **Purchases**. A draft has no stock yet.
2. Press **Receive** on a draft row, or open it and press **Receive goods**.
3. Check the batch number and the expiry date. The goods are added to stock
   once. A second receive changes nothing.
4. Record the payment to the supplier with **Record payment**.

## Stock

- **Inventory** shows the current stock and the alerts.
- **Stock movements** shows every change with the reason and the staff name.
- A stock correction needs a reason. It is written to the movement log.
- Expired stock cannot be sold. Remove it from the shelf and record a
  disposal.

## Reports you can read

Cashiers see the sales list and their own summary. Pharmacists and the owner
see the full reports and the sales analytics.
