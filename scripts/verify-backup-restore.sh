#!/usr/bin/env bash
set -euo pipefail

# Verifies PostgreSQL backup & restore integrity end-to-end:
#   1. Dumps `public` (and `drizzle` if present) from SOURCE_DATABASE_URL using pg_dump -Fc.
#   2. Validates the archive directory via pg_restore --list.
#   3. Restores into RESTORE_DATABASE_URL (must be an isolated scratch/verification DB!).
#   4. Compares exact per-table row counts between source and restored databases.
#
# Optional:
#   DUMP_PATH=/path/to/output.dump  (keeps archive at that path instead of a temp file)
#   SKIP_CLEAN=1                    (skip --clean if target DB is guaranteed empty; filters
#                                    pre-existing `SCHEMA - public` entry from pg_restore TOC)

: "${SOURCE_DATABASE_URL:?SOURCE_DATABASE_URL is required}"
: "${RESTORE_DATABASE_URL:?RESTORE_DATABASE_URL is required}"

if [ "$SOURCE_DATABASE_URL" = "$RESTORE_DATABASE_URL" ]; then
  echo "ERROR: RESTORE_DATABASE_URL must be different from SOURCE_DATABASE_URL." >&2
  exit 1
fi

ARCHIVE=""
CLEANUP_ARCHIVE=0
TOC_LIST=""
FILTERED_TOC=""
SRC_COUNTS=""
DST_COUNTS=""

if [ -n "${DUMP_PATH:-}" ]; then
  ARCHIVE="$DUMP_PATH"
  CLEANUP_ARCHIVE=0
else
  ARCHIVE="$(mktemp -t blogexpo-backup-XXXXXX.dump)"
  CLEANUP_ARCHIVE=1
fi

cleanup() {
  if [ "$CLEANUP_ARCHIVE" -eq 1 ] && [ -n "$ARCHIVE" ] && [ -f "$ARCHIVE" ]; then
    rm -f "$ARCHIVE"
  fi
  rm -f "$TOC_LIST" "$FILTERED_TOC" "$SRC_COUNTS" "$DST_COUNTS"
}
trap cleanup EXIT

SCHEMAS=(-n public)
HAS_DRIZZLE="$(psql "$SOURCE_DATABASE_URL" -Atqc "SELECT 1 FROM information_schema.schemata WHERE schema_name = 'drizzle';")"
if [ "$HAS_DRIZZLE" = "1" ]; then
  SCHEMAS+=(-n drizzle)
fi

echo "1/4 Dumping schemas (${SCHEMAS[*]}) to archive..."
pg_dump \
  --format=custom \
  --no-owner \
  --no-acl \
  "${SCHEMAS[@]}" \
  --file="$ARCHIVE" \
  "$SOURCE_DATABASE_URL"

SIZE_BYTES="$(wc -c < "$ARCHIVE" | tr -d '[:space:]')"
SHA256="$(sha256sum "$ARCHIVE" | awk '{print $1}')"
echo "Archive created: bytes=${SIZE_BYTES} sha256=${SHA256}"

echo "2/4 Validating archive table of contents..."
TOC_LIST="$(mktemp)"
pg_restore --list "$ARCHIVE" > "$TOC_LIST"

echo "3/4 Restoring archive into RESTORE_DATABASE_URL..."
RESTORE_FLAGS=(--no-owner --no-acl --exit-on-error)
if [ "${SKIP_CLEAN:-0}" = "1" ]; then
  # Every fresh PostgreSQL DB already contains schema `public`; omit its CREATE SCHEMA
  # line so `--exit-on-error` stays strict for every real table/index/data error.
  FILTERED_TOC="$(mktemp)"
  grep -vE '^[0-9]+; [0-9]+ [0-9]+ SCHEMA - public( |$)' "$TOC_LIST" > "$FILTERED_TOC"
  RESTORE_FLAGS+=(--use-list="$FILTERED_TOC")
else
  RESTORE_FLAGS+=(--clean --if-exists)
fi
pg_restore "${RESTORE_FLAGS[@]}" --dbname="$RESTORE_DATABASE_URL" "$ARCHIVE"

echo "4/4 Comparing per-table row counts between source and restored DB..."
COUNTS_SQL="SELECT table_name, (xpath('/row/cnt/text()', query_to_xml(format('SELECT count(*) AS cnt FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text::bigint AS row_count FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name;"

SRC_COUNTS="$(mktemp)"
DST_COUNTS="$(mktemp)"

psql "$SOURCE_DATABASE_URL" -AtF '|' -c "$COUNTS_SQL" > "$SRC_COUNTS"
psql "$RESTORE_DATABASE_URL" -AtF '|' -c "$COUNTS_SQL" > "$DST_COUNTS"

if ! diff -u "$SRC_COUNTS" "$DST_COUNTS"; then
  echo "ERROR: Row count mismatch detected after restore!" >&2
  exit 1
fi

TABLE_COUNT="$(wc -l < "$SRC_COUNTS" | tr -d '[:space:]')"
TOTAL_ROWS="$(awk -F'|' '{sum += $2} END {print sum + 0}' "$SRC_COUNTS")"
echo "OK: Restore verified across ${TABLE_COUNT} public tables (${TOTAL_ROWS} total rows match)."
