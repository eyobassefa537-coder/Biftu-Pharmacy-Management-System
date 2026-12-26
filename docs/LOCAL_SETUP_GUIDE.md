# Local setup guide

This guide installs Biftu Pharmacy on one Windows computer. Everything stays
local. Nothing is hosted, published or pushed.

## 1. What you need

| Item | Version | Check |
| --- | --- | --- |
| Node.js | 18 or later | `node -v` |
| npm | with Node | `npm -v` |
| MySQL Server | 8.0 | `mysql --version` |
| Git Bash | any recent | the commands below use it |
| Chrome | recent | the browser tests use it |

## 2. Install the Node packages

```bash
cd "/c/Users/hp/Desktop/Biftu pharmacy system/backend"
npm install
```

## 3. Create `backend/.env`

```bash
cd "/c/Users/hp/Desktop/Biftu pharmacy system/backend"
cp .env.example .env
```

Set these values in `backend/.env`:

| Key | Value on this computer |
| --- | --- |
| `PORT` | `4000` |
| `NODE_ENV` | `development` |
| `SESSION_SECRET` | long random text, at least 32 characters |
| `CUSTOMER_SESSION_SECRET` | a different long random text |
| `DB_HOST` | `127.0.0.1` |
| `DB_PORT` | `3307` for the local development database (or `3306` for the MySQL service) |
| `DB_USER` | `biftu_app` |
| `DB_PASSWORD` | the password for that MySQL user |
| `DB_NAME` | `biftu_pharmacy` |

Never reuse the session secrets and never commit `.env`.

## 4. Start the database

The easy way, with its own MySQL instance in `.localdb/` on port 3307:

```bash
bash scripts/dev-db.sh start
```

The script creates the folder, starts MySQL, creates the databases
`biftu_pharmacy` and `biftu_pharmacy_test`, creates the `biftu_app` user,
applies the migrations and creates the first owner if none exists.

Other commands:

```bash
bash scripts/dev-db.sh status    # is it running?
bash scripts/dev-db.sh stop      # stop it
```

If you use the MySQL service instead, create the database and user once as
root. See `docs/install.md` section 4.

## 5. Apply the migrations

```bash
cd backend
npm run db:migrate     # apply every new .sql file in order
npm run db:status      # show applied and pending migrations
```

An applied migration is never edited. A change needs a new numbered file.

## 6. Create the first owner

On a fresh installation, open `http://127.0.0.1:4000`. The sign-in page sends
you to `/setup.html`. There you enter the owner name, username and password.
The page works one time only. There is no default password.

The command line alternative is:

```bash
cd backend
npm run db:seed
```

It uses `ADMIN_USERNAME`, `ADMIN_PASSWORD` and `ADMIN_FULL_NAME` from
`backend/.env`. The owner must change that password at the first sign-in.

## 7. Start the application

Double-click **Start Biftu Pharmacy.cmd** in the project folder. The script
starts the database when needed, starts the server, waits for the health
check and opens Chrome at `http://127.0.0.1:4000`.

Or from a terminal:

```bash
npm start
```

From the project root this starts the development database first. Inside
`backend/`, `npm start` starts only the server.

Check the health endpoint: `http://127.0.0.1:4000/api/health` answers
`{"status":"ok","database":true}`.

## 8. Sample data for a demonstration

```bash
cd backend
npm run db:demo
```

This adds 26 common medicines, their batches and images. It adds only rows
whose code starts with `DEMO-` and it is idempotent. Remove them with
`node database/seed-demo.js --remove`.

The demo data is test data. It is not real stock.

## 9. Run the tests

```bash
cd backend
node --test --test-concurrency=1 ../tests/
```

The browser tests need Chrome and a free port 4099:

```bash
npx playwright test
```

The browser suite uses the test database `biftu_pharmacy_test`, never the
development database.

## 10. Stop the application

Double-click **Stop Biftu Pharmacy.cmd**, or:

```bash
bash scripts/dev-db.sh stop
```

## Troubleshooting

| Message | Cause | Fix |
| --- | --- | --- |
| `ECONNREFUSED 127.0.0.1:3307` | the development database is stopped | `bash scripts/dev-db.sh start` |
| `Migration ... was changed after it was applied` | an old `.sql` file was edited | restore the file or add a new numbered migration |
| `The database is not available` | wrong `DB_*` values in `.env` | check host, port, user and password |
| A page shows a login loop | the session cookie is blocked | use `http://127.0.0.1:4000`, not `localhost` |
