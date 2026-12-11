#!/usr/bin/env bash
#
# Start the Biftu Pharmacy app for local development.
#
#   1. Start the separate development database when it is not running.
#   2. Check that the app can connect to it.
#   3. Start the web server.
#
# The MySQL service of this computer is not touched. In production
# (NODE_ENV=production) this script skips the development database and starts
# the server directly.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND="$ROOT/backend"

if [ "${NODE_ENV:-development}" = "production" ]; then
  exec node "$BACKEND/server.js"
fi

if ! bash "$ROOT/scripts/dev-db.sh" ensure; then
  printf '\nThe development database is not ready, so the app did not start.\n' >&2
  printf 'Read .localdb/mysqld.log for the database error.\n' >&2
  exit 1
fi

# 3a. First start of the day: write one backup. It skips when today has a
# backup, and a failure never stops the app.
if ! bash "$ROOT/scripts/backup-daily.sh"; then
  printf 'Warning: the daily database backup did not run. Read .localdb/backup.log.\n' >&2
fi

if ! ( cd "$BACKEND" && node -e "
require('dotenv').config();
const { ping } = require('./config/db');
ping().then((ok) => process.exit(ok ? 0 : 1));
" ); then
  printf '\nThe app cannot reach the database. Check DB_HOST, DB_PORT, DB_USER and DB_PASSWORD in backend/.env.\n' >&2
  exit 1
fi

exec node "$BACKEND/server.js"
