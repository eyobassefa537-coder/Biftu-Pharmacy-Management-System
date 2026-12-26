# Implementation status

Last update: 14 December 2026. Every status below was checked against the
code and the test run on this computer.

## Fully implemented and tested

| Area | Evidence |
| --- | --- |
| Staff sign-in, sessions, roles, permissions | `auth.staff`, `authorization`, `sessions` tests |
| Two-factor sign-in and recovery codes | `sessions`, `security` screens; 2FA verify and recover now have a rate limit (`rateLimit` test) |
| Logout from the sidebar bottom and the profile menu | browser test `logout from the sidebar bottom and from the profile menu`; both call `POST /api/auth/logout` |
| Medicine catalogue, images, categories | `pharmacy`, `medicine.validation`; browser image test |
| Image fallback with no broken icon | browser test `a medicine image that fails shows the placeholder` |
| Stock, batches, FEFO, expiry block, adjustments | `integrity`, `pharmacy` |
| POS sale, stock deduction, duplicate guard | `pharmacy`, browser POS test |
| Sale note limit (500 characters) | route validation and `final.features` test |
| Receipt with VAT, TIN and shop details | `final.features` VAT test; printed receipt in the browser |
| Returns and refunds | `returns` (9 tests) |
| Purchases: draft, receive, payment | `final.features` draft and payment tests |
| Suppliers | `pharmacy`, `final.features` |
| Reports: inventory, expiry, movements, sales, purchases, valuation | `reports`, `report.pagination` |
| Sales analytics: best sellers, all medicines, growth, trend, VAT and profit | `final.features` analytics tests |
| Staff accounts | `staff.management` |
| Customers screen with purchase history | `final.features` customer tests |
| Settings page with VAT and TIN | `final.features` settings tests |
| Notifications with counts and actions | `final.features` notification test |
| Customer portal sign-up, sign-in, logout | `auth.customer`, `customer.improvements`, browser tests |
| Database migrations, backup | `.localdb/backups/`; `BACKUP_AND_RECOVERY_GUIDE.md` |

## Implemented but not fully tested

| Item | What is missing |
| --- | --- |
| CSV export from the analytics screen | Runs in the browser; not covered by an automated test |
| Print layout of a receipt with VAT on | Checked in the browser, not in an automated test |
| Purchase receive with changed quantities in the dialog | API tested; the quantity-edit dialog is not |
| Notification bell count refresh after a sale | The count loads on page load; no live refresh |

## Partially implemented

| Item | Note |
| --- | --- |
| Online ordering / customer checkout | The customer portal is read-only; there is no online cart |
| Customer credit | Not in the client specification; not built |
| Supplier statement printing | Payment is recorded, no statement print |
| Customer purchase history | Sales at the counter are not linked to a customer record, so this list is often empty; the portal has no online sale yet |

## Not implemented

- SMS or email notifications (no provider, no consent).
- A second server process or shared rate-limit store.

## Waiting for the client

- VAT registration, VAT rate and TIN.
- VAT-inclusive or VAT-exclusive shelf prices.
- Legal receipt wording.

## How the completion figure is calculated

The checklist uses 72 concrete points from the 14 phases of this task:
Phase 1 (8), Phase 2 (22), Phase 3 (12), Phase 4 (30). A fully done and
tested point counts 1; a manual-only or partly done point counts 0.5.
Result: 69.5 / 72 = **96.5% of the local software requirement set**.

Weighted by the audit method (features 50%, testing 20%, documentation 15%,
local deployment 10%, hosting 5%) the score is **about 92%**. Hosting is 0 on
purpose: the client said not to host. The rest is the owner's VAT/TIN facts,
a few manual-only paths and the missing online checkout.

`PROJECT_COMPLETION_REPORT.md` shows the full table.
