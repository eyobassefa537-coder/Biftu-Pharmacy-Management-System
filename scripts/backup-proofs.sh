#!/usr/bin/env bash
#
# Save the uploaded bank proof files in one archive, next to the database
# backup. The files stay private: the archive gets the same owner-only
# permissions as the SQL backup.
#
# Usage:
#   bash scripts/backup-proofs.sh save <uploads-dir> <archive.tar.gz>
#   bash scripts/backup-proofs.sh verify <uploads-dir> <archive.tar.gz>
#
# The default uploads folder is backend/uploads. It holds proofs/ with the
# stored receipt files.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

die() { printf 'STOP: %s\n' "$*" >&2; exit 1; }
say() { printf '%s\n' "$*"; }
# tar reads "C:/..." as a remote host. Send it a forward-slash path on Windows.
win_path() { cygpath -m "$1" 2>/dev/null || printf '%s' "$1"; }

command -v tar >/dev/null 2>&1 || die "tar was not found. It is needed to save the proof files."
TAR_FLAGS=()
if tar --version 2>/dev/null | grep -q 'GNU tar'; then
  # GNU tar reads "C:/..." as a remote host without this flag.
  TAR_FLAGS+=(--force-local)
fi

action="${1:-}"
case "$action" in
  save|verify) ;;
  *) die "Use: bash scripts/backup-proofs.sh save|verify <uploads-dir> <archive.tar.gz>" ;;
esac

SRC="${2:-$ROOT/backend/uploads}"
DEST="${3:-}"
[ -n "$DEST" ] || die "Name the archive file: bash scripts/backup-proofs.sh $action <uploads-dir> <archive.tar.gz>"

count_files() {
  [ -d "$1" ] || { printf '0'; return; }
  find "$1" -type f 2>/dev/null | wc -l | tr -d ' '
}

DEST_TAR="$(win_path "$DEST")"

if [ "$action" = "verify" ]; then
  [ -f "$DEST" ] || die "The proof archive was not found: $DEST"
  [ -s "$DEST" ] || die "The proof archive is empty: $DEST"
  LIST="$(tar "${TAR_FLAGS[@]}" -tzf "$DEST_TAR" 2>/dev/null)" || die "The proof archive cannot be read: $DEST"
  FILES="$(count_files "$SRC")"
  if [ "$FILES" -gt 0 ]; then
    printf '%s\n' "$LIST" | grep -q -v -E '(^\./$|/$)' \
      || die "The proof archive has no files, but $SRC has $FILES file(s)."
  fi
  say "Proof archive checked: $DEST ($FILES source file(s))"
  exit 0
fi

# save
[ -d "$SRC" ] || die "The uploads folder does not exist: $SRC"
DEST_DIR="$(dirname "$DEST")"
mkdir -p "$DEST_DIR"
PART="$DEST.part"
PART_TAR="$(win_path "$PART")"
SRC_TAR="$(win_path "$SRC")"
cleanup_part() { rm -f "$PART"; }

FILES_BEFORE="$(count_files "$SRC")"
if ! tar "${TAR_FLAGS[@]}" -czf "$PART_TAR" -C "$SRC_TAR" . ; then
  cleanup_part
  die "The proof files could not be archived. No backup archive was kept."
fi

# Check the archive before it gets its real name.
LIST="$(tar "${TAR_FLAGS[@]}" -tzf "$PART_TAR" 2>/dev/null)" || { cleanup_part; die "The new proof archive cannot be read. It is not used."; }
if [ "$FILES_BEFORE" -gt 0 ]; then
  printf '%s\n' "$LIST" | grep -q -v -E '(^\./$|/$)' \
    || { cleanup_part; die "The new proof archive has no files. It is not used."; }
fi

chmod 600 "$PART" 2>/dev/null || true
mv "$PART" "$DEST"
chmod 600 "$DEST" 2>/dev/null || true
say "Proof files saved: $DEST ($FILES_BEFORE file(s))"
