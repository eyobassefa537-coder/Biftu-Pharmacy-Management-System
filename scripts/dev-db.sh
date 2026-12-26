#!/usr/bin/env bash
#
# Local development database for Biftu Pharmacy.
#
# It runs its own MySQL server with a data folder in .localdb/.
# The MySQL service of this computer and its records are not touched.
# The server listens on 127.0.0.1 only, on the port in backend/.env
# (default 3307).
#
# Usage:
#   bash scripts/dev-db.sh start                         start the server and prepare the databases
#   bash scripts/dev-db.sh stop                          stop the server
#   bash scripts/dev-db.sh status                        show if the server answers
#   bash scripts/dev-db.sh backup [database]             write a timestamped .sql backup
#   bash scripts/dev-db.sh restore <file> <database>     load a backup into a development database
#
# The root password of this development server is random. It is kept in
# .localdb/root.cnf, which is not in Git. The app uses the values in
# backend/.env.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOCAL="$ROOT/.localdb"
DATA="$LOCAL/data"
CNF="$LOCAL/root.cnf"
LOG="$LOCAL/mysqld.log"
PIDFILE="$LOCAL/mysqld.pid"
BACKEND="$ROOT/backend"
BACKUP_DIR="$LOCAL/backups"
ENV_FILE="$BACKEND/.env"

die() { printf 'STOP: %s\n' "$*" >&2; exit 1; }
say() { printf '%s\n' "$*"; }

find_bin() {
  local name="$1" fallback="$2" var override found
  var="$(printf '%s' "$name" | tr '[:lower:]' '[:upper:]')_BIN"
  override="${!var:-}"
  if [ -n "$override" ]; then
    found="$override"
  else
    found="$(command -v "$name" 2>/dev/null || true)"
    [ -n "$found" ] || found="$fallback"
  fi
  [ -x "$found" ] || die "The MySQL program $name was not found. Set $var to its full path."
  printf '%s' "$found"
}

MYSQLD="$(find_bin mysqld "/c/Program Files/MySQL/MySQL Server 8.0/bin/mysqld.exe")"
MYSQL="$(find_bin mysql "/c/Program Files/MySQL/MySQL Server 8.0/bin/mysql.exe")"
MYSQLADMIN="$(find_bin mysqladmin "/c/Program Files/MySQL/MySQL Server 8.0/bin/mysqladmin.exe")"
MYSQLDUMP="$(find_bin mysqldump "/c/Program Files/MySQL/MySQL Server 8.0/bin/mysqldump.exe")"
BASEDIR="$(cd "$(dirname "$MYSQLD")/.." && pwd)"

win_path() { cygpath -m "$1" 2>/dev/null || printf '%s' "$1"; }
MYSQLD_BASEDIR="$(win_path "$BASEDIR")"
MYSQLD_DATADIR="$(win_path "$DATA")"

env_val() {
  grep -m1 "^$1=" "$ENV_FILE" 2>/dev/null | cut -d= -f2- | tr -d '\r' || true
}

[ -f "$ENV_FILE" ] || die "backend/.env is missing. Copy backend/.env.example and fill it first."

DB_USER="$(env_val DB_USER)"; DB_USER="${DB_USER:-biftu_app}"
DB_PASSWORD="$(env_val DB_PASSWORD)"
DB_NAME="$(env_val DB_NAME)"; DB_NAME="${DB_NAME:-biftu_pharmacy}"
DB_HOST="$(env_val DB_HOST)"; DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="$(env_val DB_PORT)"; DB_PORT="${DB_PORT:-3307}"
TEST_DB_NAME="$(env_val TEST_DB_NAME)"; TEST_DB_NAME="${TEST_DB_NAME:-biftu_pharmacy_test}"
PORT="${DEV_DB_PORT:-$DB_PORT}"

[ -n "$DB_PASSWORD" ] || die "DB_PASSWORD in backend/.env is empty."
[ "$DB_HOST" = "127.0.0.1" ] || [ "$DB_HOST" = "localhost" ] || die "This development database serves 127.0.0.1 only."
# Port 3306 belongs to the MySQL service of this computer. Never touch it.
[ "$PORT" != "3306" ] || die "The development database must not use port 3306. Set DB_PORT=3307 in backend/.env."

wait_for_server() {
  local i
  for i in $(seq 1 40); do
    if "$MYSQLADMIN" --defaults-extra-file="$CNF" ping >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  return 1
}

server_running() {
  [ -f "$CNF" ] && "$MYSQLADMIN" --defaults-extra-file="$CNF" ping >/dev/null 2>&1
}

init_data_dir() {
  if [ -d "$DATA/mysql" ]; then return 0; fi
  say "Creating the development database in .localdb/ ..."
  mkdir -p "$DATA"
  "$MYSQLD" --no-defaults --initialize-insecure \
    --basedir="$MYSQLD_BASEDIR" --datadir="$MYSQLD_DATADIR" --console >>"$LOG" 2>&1

  # Start once without a password, set a random root password, store it locally.
  nohup "$MYSQLD" --no-defaults --basedir="$MYSQLD_BASEDIR" --datadir="$MYSQLD_DATADIR" \
    --port="$PORT" --bind-address=127.0.0.1 --mysqlx=0 \
    --log-error="$LOG" --pid-file="$PIDFILE" >/dev/null 2>&1 &
  local i
  for i in $(seq 1 40); do
    if "$MYSQLADMIN" --no-defaults -h 127.0.0.1 -P "$PORT" -u root ping >/dev/null 2>&1; then break; fi
    sleep 1
  done

  local root_pass
  root_pass="$(node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")"
  "$MYSQL" --no-defaults -h 127.0.0.1 -P "$PORT" -u root \
    -e "ALTER USER 'root'@'localhost' IDENTIFIED BY '$root_pass';"

  {
    printf '[client]\n'
    printf 'user=root\n'
    printf 'password=%s\n' "$root_pass"
    printf 'host=127.0.0.1\n'
    printf 'port=%s\n' "$PORT"
  } > "$CNF"
  chmod 600 "$CNF"
  say "Root password for the development database saved in .localdb/root.cnf (not in Git)."
}

prepare_databases() {
  local sql_pass
  sql_pass="${DB_PASSWORD//\\/\\\\}"
  sql_pass="${sql_pass//\'/\'\'}"
  "$MYSQL" --defaults-extra-file="$CNF" <<SQL
CREATE DATABASE IF NOT EXISTS \`$DB_NAME\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS \`$TEST_DB_NAME\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '$DB_USER'@'localhost' IDENTIFIED BY '$sql_pass';
ALTER USER '$DB_USER'@'localhost' IDENTIFIED BY '$sql_pass';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES, DROP, CREATE TEMPORARY TABLES
  ON \`$DB_NAME\`.* TO '$DB_USER'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES, DROP, CREATE TEMPORARY TABLES
  ON \`$TEST_DB_NAME\`.* TO '$DB_USER'@'localhost';
SQL
}

run_migrations() {
  command -v npm >/dev/null 2>&1 || die "npm is not in PATH. Install Node.js first."
  ( cd "$BACKEND" && npm run --silent db:migrate && npm run --silent db:seed )
}

start() {
  init_data_dir
  if server_running; then
    say "The development database is already running on port $PORT."
  else
    say "Starting the development database on 127.0.0.1:$PORT ..."
    nohup "$MYSQLD" --no-defaults --basedir="$MYSQLD_BASEDIR" --datadir="$MYSQLD_DATADIR" \
      --port="$PORT" --bind-address=127.0.0.1 --mysqlx=0 \
      --log-error="$LOG" --pid-file="$PIDFILE" >/dev/null 2>&1 &
    wait_for_server || die "The development database did not start. Read .localdb/mysqld.log."
  fi
  prepare_databases
  run_migrations
  say "Development database ready on 127.0.0.1:$PORT (databases $DB_NAME and $TEST_DB_NAME)."
}

stop() {
  if server_running; then
    "$MYSQLADMIN" --defaults-extra-file="$CNF" shutdown
    say "Development database stopped."
  else
    say "The development database is not running."
  fi
}

check_app_connection() {
  if ! MYSQL_PWD="$DB_PASSWORD" "$MYSQL" --no-defaults -h "$DB_HOST" -P "$PORT" -u "$DB_USER" \
    -e 'SELECT 1' >/dev/null 2>&1; then
    die "The app user cannot connect to the development database on port $PORT. Check DB_USER and DB_PASSWORD in backend/.env."
  fi
}

ensure() {
  if server_running; then
    say "The development database is running on 127.0.0.1:$PORT."
  else
    say "The development database is not running. Starting it ..."
    start
  fi
  check_app_connection
  say "Database connection verified for user $DB_USER."
}

status() {
  if server_running; then
    "$MYSQLADMIN" --defaults-extra-file="$CNF" status
  else
    say "The development database is not running."
  fi
}

dev_database() {
  [ "$1" = "$DB_NAME" ] || [ "$1" = "$TEST_DB_NAME" ]
}

backup() {
  local db="${1:-$DB_NAME}" stamp file archive uploads
  dev_database "$db" || die "Backup works for $DB_NAME and $TEST_DB_NAME only."
  server_running || die "The development database is not running. Run: bash scripts/dev-db.sh start"

  mkdir -p "$BACKUP_DIR"
  chmod 700 "$BACKUP_DIR" || true
  stamp="$(date +%Y%m%d-%H%M%S)"
  file="$BACKUP_DIR/${db}_${stamp}.sql"
  archive="$BACKUP_DIR/${db}_${stamp}_uploads.tar.gz"
  uploads="${PROOF_UPLOAD_DIR:-$ROOT/backend/uploads}"

  if ! "$MYSQLDUMP" --defaults-extra-file="$CNF" --single-transaction --quick \
    --routines --triggers --no-tablespaces --set-gtid-purged=OFF "$db" > "$file"; then
    rm -f "$file"
    die "The backup did not complete. The database is unchanged."
  fi
  chmod 600 "$file"

  # The bank proof files go with the database dump.
  if ! bash "$ROOT/scripts/backup-proofs.sh" save "$uploads" "$archive"; then
    rm -f "$file" "$archive" "$archive.part"
    die "The proof file backup did not complete. No backup was kept."
  fi

  say "Backup saved: $file"
  say "Proof files saved: $archive"
}

restore() {
  local file="${1:-}" db="${2:-}"
  [ -n "$file" ] || die "Use: bash scripts/dev-db.sh restore <file> <database>"
  [ -n "$db" ] || die "Name the target database: $DB_NAME or $TEST_DB_NAME."
  [ -f "$file" ] || die "Backup file not found: $file"

  file="$(cd "$(dirname "$file")" && pwd)/$(basename "$file")"
  case "$file" in
    "$BACKUP_DIR"/*) ;;
    *) die "Restore only a file in $BACKUP_DIR." ;;
  esac

  head -1 "$file" | grep -q 'MySQL dump' || die "This file is not a MySQL dump."
  dev_database "$db" || die "Restore works for $DB_NAME and $TEST_DB_NAME only."
  server_running || die "The development database is not running. Run: bash scripts/dev-db.sh start"

  if ! "$MYSQL" --defaults-extra-file="$CNF" "$db" < "$file"; then
    die "The restore did not complete. The database may be partly changed."
  fi

  say "Restored $file into $db."
}

case "${1:-}" in
  start) start ;;
  ensure) ensure ;;
  stop) stop ;;
  status) status ;;
  backup) backup "${2:-}" ;;
  restore) restore "${2:-}" "${3:-}" ;;
  *) die "Use: bash scripts/dev-db.sh start|ensure|stop|status|backup|restore" ;;
esac
