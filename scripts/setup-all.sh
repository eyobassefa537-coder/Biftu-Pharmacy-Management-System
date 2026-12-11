#!/usr/bin/env bash
#
# One step setup for Biftu Pharmacy.
#
# Creates the databases and the MySQL app user as root, applies the
# migrations, creates the owner account, runs the full test suite and prints
# the pass and fail counts.
#
#   bash scripts/setup-all.sh
#
# It asks for the MySQL root password once. The app password comes from
# backend/.env and is never shown.
#
# Optional environment values:
#   MYSQL_ROOT_PASSWORD  use this instead of the prompt (automation only)
#   MYSQL_ROOT_USER      MySQL admin user, default root
#   MYSQL_BIN            full path to the mysql client

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND="$ROOT/backend"
ENV_FILE="$BACKEND/.env"
TEST_LOG="${TMPDIR:-/tmp}/biftu-tests.log"

step() { printf '\n== %s ==\n' "$*"; }
say() { printf '%s\n' "$*"; }
die() { printf '\nSTOP: %s\n' "$*" >&2; exit 1; }

# One value from .env. Empty when the key is absent. The value is never printed.
env_val() {
  grep -m1 "^$1=" "$ENV_FILE" 2>/dev/null | cut -d= -f2- | tr -d '\r' || true
}

step "Checking the project files"
[ -f "$ENV_FILE" ] || die "backend/.env is missing. Copy backend/.env.example and fill it first."
command -v npm >/dev/null 2>&1 || die "npm is not in PATH. Install Node.js first."

DB_USER="$(env_val DB_USER)"
DB_PASSWORD="$(env_val DB_PASSWORD)"
DB_NAME="$(env_val DB_NAME)"
DB_HOST="$(env_val DB_HOST)"
DB_PORT="$(env_val DB_PORT)"
TEST_DB_NAME="$(env_val TEST_DB_NAME)"

[ -n "$DB_PASSWORD" ] || die "DB_PASSWORD in backend/.env is empty."
DB_USER="${DB_USER:-biftu_app}"
DB_NAME="${DB_NAME:-biftu_pharmacy}"
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-3306}"
TEST_DB_NAME="${TEST_DB_NAME:-biftu_pharmacy_test}"

MYSQL="${MYSQL_BIN:-}"
[ -n "$MYSQL" ] || MYSQL="$(command -v mysql || true)"
[ -n "$MYSQL" ] || MYSQL="/c/Program Files/MySQL/MySQL Server 8.0/bin/mysql.exe"
if [ ! -x "$MYSQL" ]; then
  die "The mysql client was not found. Install MySQL, or set MYSQL_BIN to the full path of mysql."
fi

say "Project:  $ROOT"
say "MySQL:    $MYSQL"
say "App user: $DB_USER"
say "Databases: $DB_NAME, $TEST_DB_NAME"

ROOT_USER="${MYSQL_ROOT_USER:-root}"
if [ -n "${MYSQL_ROOT_PASSWORD:-}" ]; then
  ROOT_PASS="$MYSQL_ROOT_PASSWORD"
else
  printf '\nMySQL root password for %s: ' "$ROOT_USER"
  if ! IFS= read -rs ROOT_PASS; then
    printf '\n'
    die "No root password given."
  fi
  printf '\n'
  [ -n "$ROOT_PASS" ] || die "No root password given."
fi

# A single quote ends a SQL string and a backslash is an escape character in
# MySQL, so both are doubled. The hex value in .env contains neither.
SQL_PASS="${DB_PASSWORD//\\/\\\\}"
SQL_PASS="${SQL_PASS//\'/\'\'}"

step "Creating the databases, the app user and the grants"
if ! MYSQL_PWD="$ROOT_PASS" "$MYSQL" -u "$ROOT_USER" -h "$DB_HOST" -P "$DB_PORT" <<SQL
CREATE DATABASE IF NOT EXISTS \`$DB_NAME\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS \`$TEST_DB_NAME\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '$DB_USER'@'localhost' IDENTIFIED BY '$SQL_PASS';
ALTER USER '$DB_USER'@'localhost' IDENTIFIED BY '$SQL_PASS';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES, DROP, CREATE TEMPORARY TABLES
  ON \`$DB_NAME\`.* TO '$DB_USER'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES, DROP, CREATE TEMPORARY TABLES
  ON \`$TEST_DB_NAME\`.* TO '$DB_USER'@'localhost';
SQL
then
  die "The SQL step failed. The MySQL error is above. Check the root password."
fi
unset ROOT_PASS
say "Created $DB_NAME, $TEST_DB_NAME and user $DB_USER."

step "Checking the app user can connect"
if ! MYSQL_PWD="$DB_PASSWORD" "$MYSQL" -u "$DB_USER" -h "$DB_HOST" -P "$DB_PORT" -e 'SELECT 1' >/dev/null 2>&1; then
  die "The app user cannot connect. DB_USER and DB_PASSWORD in backend/.env do not match MySQL."
fi
say "Connected as $DB_USER."

step "Applying the migrations"
cd "$BACKEND"
npm run --silent db:migrate

step "Creating the owner account"
npm run --silent db:seed

step "Running the full test suite"
say "This takes a few minutes. Log: $TEST_LOG"
set +e
node --test --test-concurrency=1 --test-reporter=tap ../tests/ >"$TEST_LOG" 2>&1
TEST_STATUS=$?
set -e

read -r TOTAL PASSED FAILED < <(
  awk '/^# tests /{t=$3} /^# pass /{p=$3} /^# fail /{f=$3} END{print t+0, p+0, f+0}' "$TEST_LOG"
)

if [ "$TOTAL" -eq 0 ]; then
  say "The test runner did not finish and left no summary. Last lines of the log:"
  tail -20 "$TEST_LOG"
  die "Test run did not finish. Full log: $TEST_LOG"
fi

printf '\n---- TEST RESULT ----\n'
printf 'Tests run: %s\n' "$TOTAL"
printf 'Pass:      %s\n' "$PASSED"
printf 'Fail:      %s\n' "$FAILED"
printf '%s\n' '---------------------'

if [ "$FAILED" -ne 0 ] || [ "$TEST_STATUS" -ne 0 ]; then
  printf '\nFailing tests:\n'
  grep -E '^not ok ' "$TEST_LOG" | sed 's/^not ok [0-9]* - //' | head -20 || true
  printf '\nFull log: %s\n' "$TEST_LOG"
  exit 1
fi

say ""
say "All steps passed."
