# Backup and recovery guide

## What a backup contains

One SQL dump of a whole database: tables, rows, keys and settings. The bank
transfer proof files in `backend/uploads` go with it in a second file, an
archive named `<database>_<timestamp>_uploads.tar.gz`. Both files have the same
timestamp and the same owner-only permissions.

Other files (medicine photos and generated label cards) stay in
`frontend/images/`, so copy that folder too when you move the project to
another computer.

## Take a backup

```bash
cd "/c/Users/hp/Desktop/Biftu pharmacy system"
bash scripts/dev-db.sh backup
```

The files go to `.localdb/backups/`:

- `biftu_pharmacy_YYYYMMDD-HHMMSS.sql` — the database,
- `biftu_pharmacy_YYYYMMDD-HHMMSS_uploads.tar.gz` — the bank proof files.

The script:

1. starts the database when it is down,
2. dumps to a temporary file,
3. saves the proof files with `scripts/backup-proofs.sh` and checks the
   archive,
4. gives both files their real names only then.

A half file never looks like a good backup. If the proof archive fails, the
run stops and keeps no backup file.

## One backup a day

```bash
bash scripts/backup-daily.sh
```

It does nothing on a second run the same day and keeps a lock so two runs
cannot overlap.

Optional:

```bash
BACKUP_KEEP_DAYS=14 bash scripts/backup-daily.sh   # delete backups older than 14 days
```

Schedule it with Windows Task Scheduler:

```bash
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/schedule-backups.ps1 -Time 22:30
```

Remove the task:

```bash
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/schedule-backups.ps1 -Remove
```

## Restore the proof files

The archive holds the contents of `backend/uploads`, so the stored files stay
under `proofs/`:

```bash
tar -xzf .localdb/backups/biftu_pharmacy_YYYYMMDD-HHMMSS_uploads.tar.gz \
  -C backend/uploads
```

Extract it after the SQL restore, so the database rows that point to
`proofs/<name>` find their files again. Check the archive before you use it:

```bash
bash scripts/backup-proofs.sh verify backend/uploads \
  .localdb/backups/biftu_pharmacy_YYYYMMDD-HHMMSS_uploads.tar.gz
```

## Restore a backup

Test a restore on the test database first:

```bash
bash scripts/dev-db.sh restore .localdb/backups/biftu_pharmacy_20261214-104842.sql biftu_pharmacy_test
```

The restore command accepts only the two local databases and only files
inside `.localdb/backups/`. A restore replaces the tables of the target
database.

To restore the real development database:

```bash
bash scripts/dev-db.sh restore .localdb/backups/biftu_pharmacy_YYYYMMDD-HHMMSS.sql biftu_pharmacy
```

Stop the application first, restore, then start it again. This replaces
current records with the records of the backup. Make a fresh backup before
you restore, so you can go back.

## When to back up

- before a migration or an upgrade,
- before a large stock correction,
- at the end of every business day,
- before you move the project to another computer.

## Check a backup

```bash
ls -lh .localdb/backups/
```

A healthy dump of this system is several tens of KB and ends with
`-- Dump completed`. Next to it, the `_uploads.tar.gz` file holds the proof
files. You can also load the dump into `biftu_pharmacy_test` and open
the Reports screen.

## Test database

The automated tests use `biftu_pharmacy_test` only. They empty the mutable
tables between tests. They never touch `biftu_pharmacy`.
