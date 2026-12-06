#!/usr/bin/env bash
# Spins up a throwaway Postgres 16, loads the Supabase stub + all migrations,
# then runs the RLS test suite. Usage: supabase/tests/run_local.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
PGBIN="${PGBIN:-/usr/lib/postgresql/16/bin}"
DATA="$(mktemp -d)"
PORT="${PGPORT_TEST:-54329}"
run() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "$*"; else bash -c "$*"; fi; }
[ "$(id -u)" = 0 ] && chown postgres "$DATA"
run "$PGBIN/initdb -D $DATA -A trust -U postgres >/dev/null"
run "$PGBIN/pg_ctl -D $DATA -o '-p $PORT -k /tmp' -l $DATA/log start -w >/dev/null"
trap 'run "$PGBIN/pg_ctl -D $DATA stop -m fast >/dev/null"; rm -rf "$DATA"' EXIT
PSQL="psql -h /tmp -p $PORT -U postgres -v ON_ERROR_STOP=1 -q"
$PSQL -c "create database ao_test" >/dev/null
$PSQL -d ao_test -f "$HERE/supabase_stub.sql" >/dev/null
$PSQL -d ao_test -c "create extension pg_trgm with schema extensions" >/dev/null
for f in "$HERE"/../migrations/*.sql; do
  echo "migrate $(basename "$f")"
  # extensions that only exist on Supabase are stubbed in supabase_stub.sql
  grep -vE '^create extension if not exists (pg_net|pg_cron|pg_trgm)' "$f" > "$DATA/m.sql"
  $PSQL -d ao_test -f "$DATA/m.sql" >/dev/null
done
$PSQL -d ao_test -f "$HERE/rls_test.sql"
