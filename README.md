# Biftu Pharmacy Management System

Management system for **Biftu Pharmacy**, Jimma, Ethiopia.

All business screens are built: medicines, sales, returns and refunds,
inventory, stock movements, suppliers, purchases, reports, sales analytics,
customers, notifications, settings (with VAT and TIN) and staff accounts.
The customer portal is separate: customers can order medicines online, see
medicine photos, pay online through Chapa (when the pharmacy adds its keys)
and keep their cart and queued orders on the device while offline.

## Stack

- Frontend: HTML5, CSS3, JavaScript
- Backend: Node.js, Express.js
- Database: MySQL

## Structure

```
biftu-pharmacy-management-system/
├── frontend/                  # Client side (pages, CSS, JS, images)
│   ├── index.html             # Sign-in page
│   ├── dashboard.html         # Staff dashboard shell
│   ├── password.html          # Change-password page
│   ├── 404.html               # Page not found
│   ├── css/style.css          # All styles
│   ├── js/
│   │   ├── content.js         # All page text in one place
│   │   ├── text.js            # Applies the text from content.js
│   │   ├── login.js           # Sign-in form
│   │   ├── password.js        # Change-password form
│   │   └── app.js             # Dashboard script (shell)
│   ├── pages/                 # Extra pages
│   ├── assets/images/         # Images and icons
│   └── legacy/                # Empty prototype files, not used
├── backend/                   # Server side (Node.js, Express.js)
│   ├── server.js              # Server entry point
│   ├── app.js                 # Express app and middleware order
│   ├── config/                # Environment, database, sessions
│   ├── routes/                # Express route definitions
│   ├── controllers/           # Request handlers
│   ├── middleware/            # Auth, CSRF, rate limit, validation
│   ├── services/              # Business logic
│   ├── utils/                 # Shared helpers
│   ├── database/              # Migrations and seed
│   │   ├── migrations/        # Numbered .sql files
│   │   └── legacy/            # Old schema files, not used
│   └── legacy/                # Old prototype routes, not mounted
├── scripts/
│   ├── setup-all.sh           # One step database setup and test run
│   ├── dev-db.sh              # Separate local development database
│   └── start-app.sh           # Start the local database, then the app
├── tests/                     # Test files
├── docs/                      # Project documentation
├── package.json
├── .gitignore
└── README.md
```

Frontend and backend are separate. The frontend holds presentation and user interaction. The backend holds the API, business logic and database access.

All visible page text is in `frontend/js/content.js`. Change the text there.

## Setup

1. Install Node.js 18 or later and MySQL 8.0.
2. Copy `backend/.env.example` to `backend/.env` and set the values.
3. Run `npm install` in `backend/`.
4. Run `bash scripts/setup-all.sh` from the project root. It creates the databases and the app user as root, applies the migrations, creates the first owner account and runs the tests. See `docs/install.md` section 4.
   If you do not have the MySQL root password, run `bash scripts/dev-db.sh start` instead. It starts a separate development database in `.localdb/` on port `3307` and leaves the MySQL service alone.
5. Run `npm start` in the project root. It starts the development database when needed, then the server. In `backend/`, use `npm start` only when the database already runs.

## Use it on this Windows computer

Double-click **Start Biftu Pharmacy.cmd** in the project folder. The script
starts the local database and the server, waits for the health check and opens
`http://127.0.0.1:4000` in Chrome. Double-click **Stop Biftu Pharmacy.cmd** to
stop both.

When no owner account exists, the sign-in page sends you to
`http://127.0.0.1:4000/setup.html`. There you create the first owner with your
own name, username and password. The page works one time only. There is no
default password in this project.

The owner account must change its password at the first sign in when it was
made by `npm run db:seed`.

- `docs/install.md` — install, database setup and tests
- `docs/database.md` — tables, keys and migrations
- `docs/api.md` — every HTTP endpoint, with authentication, permissions and examples
- `docs/code-review.md` — review findings and their priority

## Demo data and medicine images

For a client demonstration, add a sample catalogue of 26 common medicines:

```bash
cd backend
npm run db:demo
```

The script adds only rows whose code starts with `DEMO-`. It changes no
medicine that you entered. Run it twice and the second run changes nothing.
Remove the sample rows again with `node database/seed-demo.js --remove`.

Every medicine gets an image automatically:

- All 26 demo medicines have a product photo in `frontend/images/medicines/`.
- A photo is used when the file name matches the medicine name (or brand),
  the strength and the dosage form, for example
  `paracetamol-500-mg-tablet.jpg`.
- A medicine without a matching photo gets a label card, written to
  `frontend/images/medicines/generated/`. A later photo replaces that card.

The image is chosen again when a medicine is added or edited. The medicine
screen has an **Organize images** button that does the same for every row.
Image lookup answers are cached in memory, so a long list does no repeated
file work.

## Status

- [x] Project folder structure
- [x] Database schema, migrations and role/permission seed (phase 1)
- [x] Authentication, sessions and permissions (phase 2)
- [x] Inventory management
- [x] Sales and point of sale
- [x] Stock tracking
- [x] Reports
- [x] Supplier and purchase management
- [x] Returns and refunds
- [x] API documentation and code review
- [x] Customer portal (sign in, sign up, account page)
- [x] Staff account management
- [x] System settings screen (name, address, contact, TIN, VAT, receipts)
- [x] Customers screen with purchase history
- [x] Notifications screen and top-bar bell
- [x] Sales analytics with graphs, growth, VAT and profit
- [x] Purchase draft, receive and supplier payment
- [x] Sidebar and profile-menu logout
- [x] Supplier payments (amount and method on each purchase)
- [x] Automated backend and browser tests
- [x] Online ordering and checkout (cart, delivery address, My Orders)
- [x] Admin order management (approve, reject, deliver, cancel)
- [x] Online bank payment through Chapa (test or live keys in `.env`)
- [x] Offline customer mode (cached pages and catalogue, queued orders, sync)
- [ ] Customer credit

## Documentation

- `docs/PROJECT_REQUIREMENTS.md` — what the system must do
- `docs/IMPLEMENTATION_STATUS.md` — what is done, tested or missing
- `docs/LOCAL_SETUP_GUIDE.md` — install on one computer
- `docs/DATABASE_GUIDE.md` — tables, keys and money rules
- `docs/ADMIN_GUIDE.md`, `docs/STAFF_GUIDE.md`, `docs/CUSTOMER_GUIDE.md`
- `docs/USER_GUIDE.md` — plain-language start page
- `docs/TESTING_REPORT.md` — test run and results
- `docs/BACKUP_AND_RECOVERY_GUIDE.md`
- `docs/PROJECT_COMPLETION_REPORT.md` — final report and percentages

## Author

Eyob Assefa
