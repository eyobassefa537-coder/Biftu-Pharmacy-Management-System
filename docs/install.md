# Install — Biftu Pharmacy Management System

This guide installs the project on a Windows computer and creates the MySQL database.
One script does the database work: the databases, the app user, the migrations,
the admin seed and the tests. The rest of this guide explains each part.

Author: Eyob Assefa

## 1. What you need

| Item | Version | Check |
| --- | --- | --- |
| Node.js | 18 or later | `node -v` |
| npm | comes with Node | `npm -v` |
| MySQL Server | 8.0 | `mysql --version` |
| Git Bash | any recent | used for the commands below |
| MySQL Workbench or MySQL Shell | optional | to look at the database |

The commands use Git Bash paths, because this computer uses Windows. Write paths with forward slashes and put them in quotes when they contain spaces.

The full HTTP API is described in `docs/api.md`. The review findings are in
`docs/code-review.md`.

## 2. Install the Node packages

```bash
cd "/c/Users/hp/Desktop/Biftu pharmacy system/backend"
npm install
```

This reads `backend/package.json` and creates `backend/node_modules`.

## 3. Create `backend/.env`

The database script (section 4) reads this file, so create it first.

Copy the template:

```bash
cd "/c/Users/hp/Desktop/Biftu pharmacy system/backend"
cp .env.example .env
```

Then open `backend/.env` in an editor and set every value.

| Key | What it holds |
| --- | --- |
| `PORT` | server port, default `4000` |
| `NODE_ENV` | `development` on this computer, `production` on the server |
| `SESSION_SECRET` | long random text for session signing. Never reuse it. |
| `DB_HOST` | `127.0.0.1` |
| `DB_PORT` | `3306` |
| `DB_USER` | `biftu_app` |
| `DB_PASSWORD` | the same password you gave the MySQL user |
| `DB_NAME` | `biftu_pharmacy` |
| `ADMIN_USERNAME` | the first owner login name |
| `ADMIN_PASSWORD` | the first owner password, at least 8 characters |
| `ADMIN_FULL_NAME` | the owner's real name |

Make strong random values with Node:

```bash
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
```

Run it once for `SESSION_SECRET`, once for `DB_PASSWORD`, and once for `ADMIN_PASSWORD`.

Rules for `.env`:

- Never commit it. The root `.gitignore` lists `.env`.
- Never send its values in chat or email.
- Use a different password for each environment (local, test, production).
- Keep `DB_PASSWORD` and the MySQL user password equal. The app cannot connect if they differ.

If you do not create `.env`, the app falls back to `root` with no password, and the migration runner prints a warning. Do not use that fallback on a real system.

## 4. Set up the database

One script does all the database work. It creates `biftu_pharmacy` and
`biftu_pharmacy_test`, creates the app user `biftu_app` with the password from
`backend/.env`, applies the migrations, creates the owner account and runs the
tests.

The grant SQL lives in that script only. This guide does not repeat it, so the
two cannot disagree.

Before you run it, finish section 2 and create `backend/.env` (section 3).

```bash
cd "/c/Users/hp/Desktop/Biftu pharmacy system"
bash scripts/setup-all.sh
```

The script asks for the MySQL **root** password once. It is not shown or saved.
The app password comes from `.env`, so you do not type it.

Optional values before the command:

| Value | Use |
| --- | --- |
| `MYSQL_ROOT_PASSWORD` | the root password, for automation. Do not keep it in a file. |
| `MYSQL_ROOT_USER` | the MySQL admin user, default `root` |
| `MYSQL_BIN` | full path to the `mysql` client, if it is not in the default place |

Expected end:

```
---- TEST RESULT ----
Tests run: 54
Pass:      54
Fail:      0
---------------------

All steps passed.
```
The number of tests grows as the project grows. What matters is `Fail: 0` and
`All steps passed.`

The app user gets rights on `biftu_pharmacy` and `biftu_pharmacy_test` only.
`biftu_pharmacy_test` is for `npm test`. The user is not `root`.

Why these rights:

| Right | Needed for |
| --- | --- |
| `SELECT`, `INSERT`, `UPDATE`, `DELETE` | normal app work |
| `CREATE`, `ALTER`, `INDEX`, `REFERENCES`, `DROP` | running the migrations |
| `CREATE TEMPORARY TABLES` | MySQL session store work |

### If the script stops

| Message | Cause | Fix |
| --- | --- | --- |
| `The mysql client was not found` | `mysql` is not in `PATH` | set `MYSQL_BIN` to the full path, for example `/c/Program Files/MySQL/MySQL Server 8.0/bin/mysql.exe` |
| `Test run did not finish` | the test run crashed | read the log path in the message |
| `Fail:` is not `0` | real test failures | read the failing test names and the log |

For a wrong root password or a connection error, see section 10.

Run the script again after a fix. It is safe to repeat: it does not delete data,
and the seed does nothing when the owner exists.

### If you do not have the MySQL root password

Use the separate development database. It runs its own MySQL server with a
data folder in `.localdb/`. It does not touch the MySQL service of this
computer or its records.

```bash
cd "/c/Users/hp/Desktop/Biftu pharmacy system"
bash scripts/dev-db.sh start
```

The script creates the two databases, the app user, the migrations and the
owner account, and it leaves the server running on the port in
`backend/.env`. The root password of this server is random and stays in
`.localdb/root.cnf`, which is not in Git.

| Command | Use |
| --- | --- |
| `bash scripts/dev-db.sh start` | start the server and prepare the databases |
| `bash scripts/dev-db.sh ensure` | start it only when it is down, then check the app login |
| `bash scripts/dev-db.sh stop` | stop the server |
| `bash scripts/dev-db.sh status` | show if the server answers |
| `bash scripts/dev-db.sh backup [database]` | write a timestamped backup |
| `bash scripts/dev-db.sh restore <file> <database>` | load a backup into a development database |

Set `DB_PORT` in `backend/.env` to the port of this server (default `3307`).

## 5. Check that the app user can connect

The script in section 4 already does this check. Use these commands only when
you need to find a connection problem.

**With the MySQL client:**

```bash
"/c/Program Files/MySQL/MySQL Server 8.0/bin/mysql.exe" -u biftu_app -p -h 127.0.0.1 -e "SELECT CURRENT_USER();"
```

Type the `DB_PASSWORD` value. Expected output:

```
+---------------------+
| CURRENT_USER()      |
+---------------------+
| biftu_app@localhost |
+---------------------+
```

**With Node** (works before the database exists, because it does not select one):

```bash
cd "/c/Users/hp/Desktop/Biftu pharmacy system/backend"
node -e "require('dotenv').config();const m=require('mysql2/promise');m.createConnection({host:process.env.DB_HOST,port:Number(process.env.DB_PORT),user:process.env.DB_USER,password:process.env.DB_PASSWORD}).then(async c=>{const [r]=await c.query('SELECT CURRENT_USER() AS user');console.log('Connected as',r[0].user);await c.end();}).catch(e=>{console.error('Connection failed:',e.message);process.exit(1);})"
```

Expected: `Connected as biftu_app@localhost`.

If this fails, fix it before you run the migrations. The migration runner uses the same values.

## 6. Run the migrations

The script in section 4 already runs these steps. Use them only to run one
part again by hand.

```bash
cd "/c/Users/hp/Desktop/Biftu pharmacy system/backend"
npm run db:migrate
npm run db:status
```

Expected: three applied files.

```
applied  001_initial_schema.sql
applied  002_roles_and_permissions.sql
applied  003_pharmacy_settings.sql
```

The script in section 4 creates `biftu_pharmacy`. The runner then adds 25 tables: 22 business tables, two session tables (`sessions`, `customer_sessions`), and the `schema_migrations` table.

## 7. Create the owner account

The script in section 4 already does this step.

```bash
npm run db:seed
```

Expected:

```
Admin account created.
  Username: admin
  Role:     owner
```

The seed creates one account and no business records. It is safe to run again: it does nothing when the username already exists.

The seed marks the account so it must change the password after the first sign-in.

## 8. Start the server

From the project root, this command starts the development database when it is
down, checks the app connection and then starts the server:

```bash
cd "/c/Users/hp/Desktop/Biftu pharmacy system"
npm start
```

In the `backend` folder, `npm start` starts only the server. It stops with a
clear message when the database does not answer. Start the development
database first in that case.

Open `http://localhost:4000`.

A staff member with `must_change_password` set can open only the password page.
The server reads the flag from the `users` table on every page request and on
every staff API call. The session holds the user id only, so a browser cookie,
a browser variable or a stale session cannot skip the change. The server
redirects every other protected page to `/password.html`, and the staff API
answers `403` with the code `password_change_required` until the password
changes. After the change, the app goes to the dashboard for the role. The flag
is cleared in the database, so later logins go straight to the dashboard.

To require the change again, set the flag by hand and the next page request
obeys it. To close an account, set `is_active = 0`; the next page request
sends that user to the sign-in page.

Check the database link:

```bash
curl http://localhost:4000/api/health
```

Expected: `{"status":"ok","database":true,...}`.

The sign-in page works with the staff account from section 7. After sign in, the
staff dashboard opens. The business screens (inventory, sales, reports) come in
later phases, so the dashboard shows its shell only.

Remove expired and orphaned login sessions at any time:

```bash
cd backend
npm run db:sessions:clean
```

The command keeps every valid session of an active account. It does not log out
normal users.

## 9. Back up and restore the development database

```bash
bash scripts/dev-db.sh backup
bash scripts/dev-db.sh backup biftu_pharmacy_test
```

Each backup is a plain `.sql` file in `.localdb/backups/`, with the database name
and a timestamp. The folder is not in Git, and the files contain no passwords.
On Windows the folder is inside your user profile, and the files are as private
as your Windows account. On Linux and macOS the backup command also sets the
folder and file permissions to the owner only.

### Daily automatic backup

The daily script starts the development database when it is down, writes one
backup per day, and writes the result to `.localdb/backup.log`.

```bash
bash scripts/backup-daily.sh
```

How it protects the backups:

| Rule | What happens |
| --- | --- |
| One run at a time | a lock folder `.localdb/backup.lock` stops a second run |
| One backup per day | a second run the same day does nothing |
| Database down | the script starts it; if it does not start, the run stops and adds the reason to the log |
| Incomplete dump | the dump goes to a `.part` file and gets its real name only after the header, the end marker and the size pass |
| Access | files are owner-only (`chmod 600`), the folder is `700`, and `.localdb/` is not in Git |

`npm start` also runs the daily backup once before the server starts. The
script skips the run when a backup from today already exists, so the app start
and the scheduled task do not make two files.

Schedule it once with Windows Task Scheduler. The task runs every day at 20:00
while the Windows user is signed in. It stores no password. A task of this kind
runs only in a normal signed-in Windows session. If the computer is off at
20:00, the task runs at the next start (`StartWhenAvailable`).

```bash
npm run db:backup:schedule
```

Change the time with `-Time`, and remove the task when you do not need it:

```bash
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/schedule-backups.ps1 -Time 22:30
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/schedule-backups.ps1 -Remove
```

To keep only the last 14 days, set `BACKUP_KEEP_DAYS=14` before the run, for
example in the task command. Without that value the script keeps every backup.

Restore a backup into one named database:

```bash
bash scripts/dev-db.sh restore .localdb/backups/biftu_pharmacy_test_20261211-101500.sql biftu_pharmacy_test
```

The restore command accepts only the two development databases and only files in
`.localdb/backups/`. A restore replaces the tables in the target database. Test a
restore on `biftu_pharmacy_test` first.

### Restore by hand

Use the MySQL client when the restore command refuses a file. Load first into
`biftu_pharmacy_test` and look at the result before you touch
`biftu_pharmacy`.

```bash
cd "/c/Users/hp/Desktop/Biftu pharmacy system"
"/c/Program Files/MySQL/MySQL Server 8.0/bin/mysql.exe" \
  --defaults-extra-file=.localdb/root.cnf biftu_pharmacy_test \
  < .localdb/backups/biftu_pharmacy_test_20261211-104432.sql

"/c/Program Files/MySQL/MySQL Server 8.0/bin/mysql.exe" \
  --defaults-extra-file=.localdb/root.cnf biftu_pharmacy_test \
  -e "SELECT id, username, role_id FROM users;"
```

The file replaces the tables in the named database. A backup made from
`biftu_pharmacy` restores into `biftu_pharmacy_test` the same way. Never use
this command on the production database without a fresh backup.

## 10. Troubleshooting

| Message | Cause | Fix |
| --- | --- | --- |
| `ERROR 1045` when you run `mysql -u root -p` | wrong root password, or the account has no admin rights | use the correct root password; ask the computer owner |
| `Access denied for user 'biftu_app'@'localhost'` | wrong `DB_PASSWORD` in `.env`, or the user was not created | run `bash scripts/setup-all.sh` again (section 4) |
| `ECONNREFUSED 127.0.0.1:3306` | MySQL is not running | start the MySQL service |
| `Unknown database 'biftu_pharmacy'` | the databases were not created | run `bash scripts/setup-all.sh` (section 4) |
| `Migration ... was changed after it was applied` | an applied `.sql` file was edited | restore the file, or add a new numbered migration |
| `ER_TABLEACCESS_DENIED_ERROR` | the grant is incomplete | run `bash scripts/setup-all.sh` again (section 4) |
| `No .env file at ...` | `.env` is missing | copy `.env.example` and fill it |

## 11. Security checklist before production

- [ ] `SESSION_SECRET` is long, random and different from the local one.
- [ ] `ADMIN_PASSWORD` is not the default and was changed at first sign-in.
- [ ] `NODE_ENV=production`.
- [ ] The app user has rights on `biftu_pharmacy` and `biftu_pharmacy_test` only.
- [ ] `.env` is not in Git.
- [ ] The database port is not open to the internet.
- [ ] A backup exists before the first real data entry.
