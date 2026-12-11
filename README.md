# Biftu Pharmacy Management System

Management system for **Biftu Pharmacy**, Jimma, Ethiopia.

Phase 1 (database) and phase 2 (authentication, sessions and permissions) are
complete. The business screens are built in the next phases.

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
│   ├── 404.html               # Page not found
│   ├── css/style.css          # All styles
│   ├── js/
│   │   ├── content.js         # All page text in one place
│   │   ├── text.js            # Applies the text from content.js
│   │   ├── login.js           # Sign-in form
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
│   └── setup-all.sh           # One step database setup and test run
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
5. Run `npm start` in `backend/`.

Database details are in `docs/database.md`.

## Status

- [x] Project folder structure
- [x] Database schema, migrations and role/permission seed (phase 1)
- [x] Authentication, sessions and permissions (phase 2)
- [ ] Inventory management
- [ ] Sales and point of sale
- [ ] Stock tracking
- [ ] Reports
- [ ] Supplier and user management

## Author

Eyob Assefa
