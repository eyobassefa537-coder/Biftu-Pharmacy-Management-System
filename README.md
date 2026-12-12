# Biftu Pharmacy Management System

Management system for **Biftu Pharmacy**, Jimma, Ethiopia.

All business screens are built: medicines, sales, returns and refunds,
inventory, stock movements, suppliers, purchases and reports. Staff account
management, settings and customer features come in the next phases.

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

- `docs/install.md` — install, database setup and tests
- `docs/database.md` — tables, keys and migrations
- `docs/api.md` — every HTTP endpoint, with authentication, permissions and examples
- `docs/code-review.md` — review findings and their priority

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
- [ ] Staff account management
- [ ] System settings screens
- [ ] Customer credit and supplier payments
- [ ] Online ordering and checkout
- [ ] Automated browser tests

## Author

Eyob Assefa
