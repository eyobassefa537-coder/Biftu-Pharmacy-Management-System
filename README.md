# Biftu Pharmacy Management System

Management system for **Biftu Pharmacy**, Jimma, Ethiopia.

This repository currently contains the **project structure only**. Application features are not implemented yet.

## Stack

- Frontend: HTML5, CSS3, JavaScript
- Backend: Node.js, Express.js
- Database: MySQL

## Structure

```
biftu-pharmacy-management-system/
├── frontend/                  # Client side (HTML, CSS, JS, images)
│   ├── index.html             # Entry page
│   ├── pages/                 # Extra pages
│   ├── css/style.css          # Styles
│   ├── js/app.js              # Frontend script
│   └── assets/images/         # Images and icons
├── backend/                   # Server side (Node.js, Express.js)
│   ├── server.js              # Server entry point
│   ├── config/                # Configuration (environment, database)
│   ├── routes/                # Express route definitions
│   ├── controllers/           # Request handlers
│   ├── middleware/            # Auth, validation, error handling
│   ├── services/              # Business logic
│   └── database/              # Schema and setup scripts
│       └── migrations/        # Database migrations
├── tests/                     # Test files
├── docs/                      # Project documentation
├── package.json
├── .env.example
├── .gitignore
└── README.md
```

Frontend and backend are separate. The frontend holds presentation and user interaction. The backend holds the API, business logic and database access.

## Setup

1. Install Node.js 18 or later and MySQL 8.0.
2. Copy `backend/.env.example` to `backend/.env` and set the values.
3. Run `npm install` in `backend/`.
4. Run `npm run db:migrate` in `backend/` to create the database and tables.
5. Run `npm run db:seed` in `backend/` to create the first owner account.
6. Run `npm start` in `backend/`.

Database details are in `docs/database.md`.

## Status

- [x] Project folder structure
- [x] Database schema, migrations and role/permission seed (phase 1)
- [ ] Authentication
- [ ] Inventory management
- [ ] Sales and point of sale
- [ ] Stock tracking
- [ ] Reports
- [ ] Supplier and user management

## Author

Eyob Assefa
