#!/usr/bin/env bash
#
# Daily backup for the local Biftu Pharmacy development database.
#
# It is safe to run more than once a day and safe to run from a scheduler.
#
#   1. One run at a time. A lock folder stops a second run.
#   2. One backup per day. A second run the same day does nothing.
#   3. The database is started first when it is down. If it does not start,
#      the script stops and writes the reason to .localdb/backup.log.
#   4. The dump and the bank proof files from backend/uploads go to temporary
#      files first. They get their real names only after both are complete and
#      checked, so a half file never looks like a good backup.
#   5. Backups are in .localdb/backups/, which is not in Git.
#
# Usage:
#   bash scripts/backup-daily.sh
#
# Optional values:
#   BACKUP_TIME=20:00        used by the scheduler script only
#   BACKUP_KEEP_DAYS=14      delete backups older than this many days
#                            (no value means keep every backup)

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOCAL="$ROOT/.localdb"
BACKUP_DIR="$LOCAL/backups"
LOG="$LOCAL/backup.log"
LOCK="$LOCAL/backup.lock"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-}"

mkdir -p "$LOCAL"
touch "$LOG"

log() { printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >>"$LOG"; }
say() { printf '%s\n' "$*"; }
stop() {
  log "STOP: $*"
  say "STOP: $*"
  exit 1
}

# 1. One run at a time. mkdir is atomic on every file system this project uses.
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR" 2>/dev/null || true

if ! mkdir "$LOCK" 2>/dev/null; then
  stop "Another backup run holds $LOCK. Remove the folder only if no backup is running."
fi
trap 'rmdir "$LOCK" 2>/dev/null || true' EXIT

DB_NAME="$(grep -m1 '^DB_NAME=' "$ROOT/backend/.env" 2>/dev/null | cut -d= -f2- | tr -d '\r' || true)"
DB_NAME="${DB_NAME:-biftu_pharmacy}"

# 2. One backup per day for the app database.
TODAY="$(date +%Y%m%d)"
if compgen -G "$BACKUP_DIR/${DB_NAME}_${TODAY}-*.sql" >/dev/null; then
  log "A backup from today already exists for $DB_NAME. Nothing to do."
  say "A backup from today already exists for $DB_NAME. Nothing to do."
  exit 0
fi

# 3. The database must run. dev-db.sh starts it and checks the app login.
if ! bash "$ROOT/scripts/dev-db.sh" ensure >>"$LOG" 2>&1; then
  stop "The development database did not start. Read .localdb/mysqld.log and .localdb/backup.log."
fi

# 4. Dump to a temporary file, check it, then rename it.
STAMP="$(date +%Y%m%d-%H%M%S)"
FINAL="$BACKUP_DIR/${DB_NAME}_${STAMP}.sql"
FINAL_PROOFS="$BACKUP_DIR/${DB_NAME}_${STAMP}_uploads.tar.gz"
PART="$BACKUP_DIR/.${DB_NAME}_${STAMP}.sql.part"
PART_PROOFS="$BACKUP_DIR/.${DB_NAME}_${STAMP}_uploads.tar.gz.part"
UPLOADS="${PROOF_UPLOAD_DIR:-$ROOT/backend/uploads}"

cleanup_part() { rm -f "$PART" "$PART_PROOFS"; }
trap 'cleanup_part; rmdir "$LOCK" 2>/dev/null || true' EXIT

if ! bash "$ROOT/scripts/dev-db.sh" backup "$DB_NAME" >>"$LOG" 2>&1; then
  stop "The backup command failed. The database is unchanged."
fi

# dev-db.sh writes its own timestamped file. Rename it to a temporary name,
# check the content, then give it the final name.
# Match the exact app database name and timestamp only, so a test database
# backup (for example biftu_pharmacy_test_...) is never picked.
APP_DUMP_GLOB="${DB_NAME}_[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9][0-9][0-9].sql"
NEWEST="$(ls -1t "$BACKUP_DIR"/$APP_DUMP_GLOB 2>/dev/null | head -1 || true)"
[ -n "$NEWEST" ] || stop "The backup file was not found after the dump."
NEWEST_PROOFS="${NEWEST%.sql}_uploads.tar.gz"
[ -f "$NEWEST_PROOFS" ] || stop "The proof file backup was not found after the dump."
mv "$NEWEST" "$PART"
mv "$NEWEST_PROOFS" "$PART_PROOFS"

SIZE="$(wc -c <"$PART" | tr -d ' ')"
[ "$SIZE" -gt 1000 ] || stop "The backup is too small ($SIZE bytes). It is not used."

head -1 "$PART" | grep -q 'MySQL dump' || stop "The backup has no MySQL dump header. It is not used."
tail -5 "$PART" | grep -q 'Dump completed' || stop "The backup did not finish. It is not used."

if ! bash "$ROOT/scripts/backup-proofs.sh" verify "$UPLOADS" "$PART_PROOFS" >>"$LOG" 2>&1; then
  stop "The proof file backup is not complete. No backup was kept."
fi

chmod 600 "$PART" "$PART_PROOFS" 2>/dev/null || true
mv "$PART" "$FINAL"
mv "$PART_PROOFS" "$FINAL_PROOFS"
chmod 600 "$FINAL" "$FINAL_PROOFS" 2>/dev/null || true

# 5. Optional: remove old backups.
if [ -n "$KEEP_DAYS" ]; then
  find "$BACKUP_DIR" -maxdepth 1 -name "$APP_DUMP_GLOB" -type f -mtime "+$KEEP_DAYS" -delete 2>/dev/null || true
  find "$BACKUP_DIR" -maxdepth 1 -name "${DB_NAME}_[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9][0-9][0-9]_uploads.tar.gz" -type f -mtime "+$KEEP_DAYS" -delete 2>/dev/null || true
fi

log "Backup saved: $FINAL ($SIZE bytes)"
say "Backup saved: $FINAL ($SIZE bytes)"
log "Proof files saved: $FINAL_PROOFS"
say "Proof files saved: $FINAL_PROOFS"
