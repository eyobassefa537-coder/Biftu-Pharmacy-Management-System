# Install — Biftu Pharmacy Management System

This guide installs the project on a Windows computer and creates the MySQL database.
It covers the database user, `backend/.env`, the migrations and the admin seed.

Author: Eyob Assefa

## 1. What you need

| Item | Version | Check |
| --- | --- | --- |
| Node.js | 18 or later | `node -v` |
| npm | comes with Node | `npm -v` |
| MySQL Server | 8.0 | `mysql --version` |
| Git Bash | any recent | used for the commands below |
| MySQL Workbench or MySQL Shell | optional | a GUI for the SQL steps |

The commands use Git Bash paths, because this computer uses Windows. Write paths with forward slashes and put them in quotes when they contain spaces.

## 2. Install the Node packages

```bash
cd "/c/Users/hp/Desktop/Biftu pharmacy system/backend"
npm install
```

This reads `backend/package.json` and creates `backend/node_modules`.

## 3. Create the MySQL app user

The app must not use the `root` account. It gets its own user with rights on one database only.

The commands below read the password from `backend/.env`, so you do not type it twice. Create `.env` first (section 4), then come back here.

```bash
cd "/c/Users/hp/Desktop/Biftu pharmacy system/backend"
DBPASS=$(grep '^DB_PASSWORD=' .env | cut -d= -f2-)
"/c/Program Files/MySQL/MySQL Server 8.0/bin/mysql.exe" -u root -p -e "
CREATE USER IF NOT EXISTS 'biftu_app'@'localhost' IDENTIFIED BY '$DBPASS';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES, DROP, CREATE TEMPORARY TABLES
  ON biftu_pharmacy.* TO 'biftu_app'@'localhost';
FLUSH PRIVILEGES;"
```

- `-p` asks for the **root** password. Type it and press Enter.
- No output means success.
- `ERROR 1045 (28000)` means the root password is wrong.
- The grant works before the database exists. The migration runner creates `biftu_pharmacy`.

**Option B — MySQL Workbench.** Sign in as `root`, open a query tab, and run the same three statements. Replace `$DBPASS` with the real value from `backend/.env`. Do not save the tab with the password in it.

Why these rights:

| Right | Needed for |
| --- | --- |
| `SELECT`, `INSERT`, `UPDATE`, `DELETE` | normal app work |
| `CREATE`, `ALTER`, `INDEX`, `REFERENCES`, `DROP` | running the migrations |
| `CREATE TEMPORARY TABLES` | MySQL session store work |

The user gets no rights on other databases. It is not a `root` account.

## 4. Create `backend/.env`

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

## 5. Check that the app user can connect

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

The runner creates the database `biftu_pharmacy`, then 25 tables: 22 business tables, two session tables (`sessions`, `customer_sessions`), and the `schema_migrations` table.

## 7. Create the owner account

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

The seed marks the account so it must change the password after the first sign-in. The check for that flag is built in phase 2.

## 8. Start the server

```bash
npm start
```

Open `http://localhost:4000`.

Check the database link:

```bash
curl http://localhost:4000/api/health
```

Expected: `{"status":"ok","database":true,...}`.

**Important:** after phase 1, the old login route and old data routes do not match the new schema. The sign-in page cannot be used until phase 2 rebuilds authentication. Today only `/api/health` and the static pages work.

## 9. Troubleshooting

| Message | Cause | Fix |
| --- | --- | --- |
| `ERROR 1045` when you run `mysql -u root -p` | wrong root password | use the correct root password; ask the computer owner |
| `Access denied for user 'biftu_app'@'localhost'` | wrong `DB_PASSWORD` in `.env`, or the user was not created | repeat section 3, then check section 5 |
| `ECONNREFUSED 127.0.0.1:3306` | MySQL is not running | start the MySQL service |
| `Unknown database 'biftu_pharmacy'` | migrations not run | `npm run db:migrate` |
| `Migration ... was changed after it was applied` | an applied `.sql` file was edited | restore the file, or add a new numbered migration |
| `ER_TABLEACCESS_DENIED_ERROR` | the grant is incomplete | repeat section 3 with the full grant list |
| `No .env file at ...` | `.env` is missing | copy `.env.example` and fill it |

## 10. Security checklist before production

- [ ] `SESSION_SECRET` is long, random and different from the local one.
- [ ] `ADMIN_PASSWORD` is not the default and was changed at first sign-in.
- [ ] `NODE_ENV=production`.
- [ ] The app user has rights on `biftu_pharmacy` only.
- [ ] `.env` is not in Git.
- [ ] The database port is not open to the internet.
- [ ] A backup exists before the first real data entry.
