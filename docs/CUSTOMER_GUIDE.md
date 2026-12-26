# Customer guide

The customer portal is separate from the staff screens.

## Create an account

1. Open `http://127.0.0.1:4000/customer-signup.html`.
2. Enter your full name, your phone number and a password.
3. Use a password that other people cannot guess. The page shows the rule.
4. Press **Create account**.

One phone number can have one account. Repeated sign-ups from the same
address are slowed down on purpose.

## Sign in

1. Open `http://127.0.0.1:4000/customer-signin.html`.
2. Enter your phone number and password.

## What you can see

- Your own name and phone number.
- The medicine gallery with pictures, names, generic name, strength and price.
- The bottom action bar under the gallery: **Review Cart**, **Submit Order**
  and **All Orders**. There are no cart or order links at the top of the page.
- A floating **Cart** button at the bottom corner of the screen. It shows the
  item count and subtotal and opens the cart popup from anywhere in the gallery.

## Order medicines

1. On the gallery, press **Add to Cart** on a medicine that is in stock. Use
   the − and + buttons to change the quantity.
2. At the bottom of the gallery, after all medicine cards, press
   **Review Cart** or **Submit Order** (or tap the floating **Cart** button).
   The cart and checkout popup opens over the gallery.
3. In the popup, use − and + to change quantities or **Remove** to take a
   medicine out. The subtotal, delivery fee and grand total update at once.
   The delivery fee comes from the pharmacy owner's delivery settings. The
   popup also shows when delivery is free for a larger order, and when an
   order is below the minimum order amount.
4. Fill the delivery address: receiver name, phone, city or town, area or
   woreda, and the address detail (kebele, street, house number or landmark).
5. Choose the payment: **Bank transfer**, **Pay online** (bank card, bank
   account or Telebirr through Chapa, when the pharmacy has set it up) or
   **Pay at pickup / on delivery**.
6. With **Bank transfer**, the popup shows the pharmacy's real bank details.
   Transfer the money first, then enter the bank reference and the amount you
   sent, and upload the receipt (JPG, JPEG, PNG or PDF, 5 MB or less). The
   receipt is **required**: without it the order is not sent. The order goes
   to the pharmacy together with the receipt, so the cashier and admin can
   verify the payment. The payment status becomes waiting for pharmacy
   verification.
7. Press **Submit Order**. The cart popup closes and the **All Orders** popup
   opens with a confirmation and your order number. The pharmacy reviews the
   order before it is approved. Pressing the button twice does not make a
   second order.
8. Press **All Orders** at the bottom of the gallery (or tap the floating
   **Cart** button and submit an order) to open the orders popup. It shows
   each order number, the order date, the medicine names and quantities, the
   payment method and payment status, the order status, the delivery address,
   the delivery fee and, for bank transfer, the payment proof status. A
   pending unpaid order can be cancelled there. An unpaid online order can be
   paid with **Pay now**. The full pages **cart.html** and **my-orders.html**
   still work from the links inside the popups.

Stock, prices, VAT and the total are checked again on the server. If an item
runs out before you submit, the order is refused with a clear message.

## Offline use

- With no internet, the portal still opens the pages and medicine list saved
  on this device.
- You can add medicines to the cart and fill the checkout form. Pressing
  **Submit Order** saves the order on the device and shows it under **All
  Orders** as waiting. A bank transfer receipt needs internet, so submit a
  bank transfer order when the internet is back.
- When the internet returns, the waiting order is sent to the pharmacy on its
  own. The same reference is reused, so it is never sent twice.
- An online bank payment needs internet. A waiting online order can be paid
  with **Pay now** after the order is sent.
- Open the portal once with internet first, so the pages and catalogue are
  saved on the device.

## What you cannot see

- The staff dashboard, reports, suppliers or purchase costs.
- Any other customer's name, phone number or history.
- Nothing about your account is shared with another customer.

## Sign out

Press **Sign out** at the top right. The customer session ends. The staff
session is a different cookie, so signing out here does not sign out a staff
member on another screen, and the reverse is also true.

## Problems

- **"Phone or password is not correct"**: check the number format, for
  example `+2519...`, and the password. The page does not say which one is
  wrong, on purpose.
- **"Too many attempts"**: wait 15 minutes.
- **Forgotten password**: a staff member with the owner role must help. The
  portal has no email reset because the pharmacy has no mail service.

## Customer dashboard (redesigned)

- **Medicine gallery first**: the dashboard opens on the medicine gallery.
  Each card shows the medicine photo, name, generic name, strength, dosage
  form, selling price, stock and an **Add to Cart** button. Only medicines
  that are in stock are shown.
- **Search and category filter**: type in the search box or press a category
  button above the gallery.
- **Profile**: your account card is no longer on the main dashboard. Press
  **My Profile** at the top right to see your name, phone, email and address.
- **Shopping cart**: press the floating **Cart** button (or **Review Cart**
  at the bottom of the gallery). The popup shows each medicine with its photo,
  unit price, quantity buttons (+ and -), **Remove**, line total, subtotal,
  VAT when the pharmacy is VAT registered, delivery fee and grand total.
  **Continue Shopping** closes the popup. **Proceed to Checkout** moves to the
  checkout step.
- **Delivery or pickup**: choose delivery to your address or pickup at the
  pharmacy. Pickup needs only your name and phone and pays no delivery fee.
  Only the server sets the fee and the total from the pharmacy settings.
- **Bank transfer**: choose **Bank transfer** to see the pharmacy bank details
  from Settings and the exact amount to transfer. Add the bank reference,
  transferred amount and the receipt (JPG, JPEG, PNG or PDF, 5 MB or less).
  You see a preview before you submit and can replace the file. The order and
  the receipt go to the pharmacy together. The payment stays **Payment
  verification** until a staff member checks the receipt.
- **Statuses you can see**: Pending payment, Payment verification, Payment
  approved, Preparing, Ready, Out for delivery, Delivered, Cancelled and
  Payment rejected. If the pharmacy rejects your receipt, you see the reason
  and can upload a corrected receipt on the order card.
- **All Orders** is at the bottom of the gallery (and on the floating cart
  bar). It lists your orders with order number, date, medicines, total,
  payment method, payment status, order status, receipt status and delivery
  information. Press **Track order** to see the progress steps, payment
  information, delivery information, courier name and phone number and the
  full status history.
- **Notifications**: the top bar has a **Notifications** button with an unread
  count. It shows when the pharmacy receives your order, receives your bank
  receipt, approves or rejects your payment (with the reason), and when your
  order moves to the next stage. Open the popup to read them; they are then
  marked as read. The dashboard checks for new updates every 30 seconds and
  refreshes the open order list when something changes.
- **Cashier and admin**: a new order and every bank receipt waiting for
  verification appear in staff **Notifications** with a count. An authorized
  **cashier** (and the owner or a pharmacist) can open **Customer orders**.
  The order view shows the customer name, phone, address or pickup, medicines,
  total, bank reference, transferred amount, order date and the uploaded
  receipt (image preview and a link to the file). Press **Reject payment** to
  send the receipt back with a required reason, or **Approve payment** to mark
  the payment as paid. The payment status and the order page update at once,
  the customer receives a notification, and the same receipt cannot be
  approved or rejected twice. Receipt files are served only to the owning
  customer or to staff with order review permission.
- **Phone, tablet and desktop**: the dashboard fits all screen sizes. On a
  phone the cart and order lines stack into cards, the progress tracker shows
  as a compact 3 × 2 grid, the popups open as a bottom sheet, buttons are
  large enough to tap, and the floating cart button moves away when the bottom
  order bar is on screen.
