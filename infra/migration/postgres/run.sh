#!/usr/bin/env bash
set +x
set -euo pipefail
umask 077
cd "$(dirname "$0")"
stage=${LAZULI_ENV:-}
mode=${1:---dry-run}
phase=configuration
trap 'printf "Falha na etapa %s. Migração interrompida.\n" "$phase" >&2' EXIT
[[ $# -le 1 && ($stage == staging || $stage == prod) ]]
[[ $mode == --dry-run || $mode == --restore || $mode == --verify ]]
[[ ${PGSERVICEFILE:-} == /* && ${PGPASSFILE:-} == /* && -r $PGSERVICEFILE && -r $PGPASSFILE ]]
db="lazuli_$stage"
source_service="${db}_source"
target_service="${db}_target"

# libpq uses only the provisioned service and password files. Never inherit PGHOST,
# PGOPTIONS, PGPASSWORD or other connection overrides from the caller.
client() {
  env -i PATH="$PATH" PGSERVICEFILE="$PGSERVICEFILE" PGPASSFILE="$PGPASSFILE" \
    PGCONNECT_TIMEOUT=15 PGSSLMODE=verify-full "$@" 2>/dev/null
}

for binary in psql pg_dump pg_restore; do
  [[ $(client "$binary" --version) == *" (PostgreSQL) 16."* ]]
done
command -v sha256sum >/dev/null
# Only a verified TLS connection may replace the default verify-full.
awk -F= '
  /^[[:space:]]*sslmode[[:space:]]*=/ && $2 !~ /^[[:space:]]*verify-(full|ca)[[:space:]]*$/ {exit 1}
' "$PGSERVICEFILE"

query() {
  local service=$1
  shift
  client psql -X -qAtw -v ON_ERROR_STOP=1 -d "service=$service" "$@"
}

identity() {
  query "$1" -c "SELECT inet_server_addr()::text || ':' || inet_server_port()
    WHERE current_database() = '$db'
      AND current_setting('server_version_num')::int / 10000 = 16
      AND (SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid())
      AND NOT pg_is_in_recovery();"
}

equivalent_checks() {
  {
    echo 'BEGIN; CREATE TEMP TABLE original_checks(relation text, label text PRIMARY KEY, definition text, equivalent text);'
    echo 'COPY pg_temp.original_checks(relation, label, definition) FROM STDIN;'
    query "$source_service" -c "COPY (
        SELECT t.relname, c.conname, pg_get_constraintdef(c.oid)
        FROM pg_constraint c JOIN pg_class t ON c.conrelid=t.oid
        WHERE t.relnamespace='public'::regnamespace AND c.contype='c' AND c.convalidated
          AND (t.relname,c.conname) IN (('Contract','Contract_scholarship_check'),
            ('MaterialOrder','MaterialOrder_scholarship_check'),
            ('EmployeeProfile','EmployeeProfile_employment_type_check'))
      ) TO STDOUT" || return 1
    echo '\.'
    cat checks.sql
  } | query "$target_service" -F $'\t' -f -
}

schema_digest() {
  # Replace complete, server-verified lines only. Keep commas, ordering and every
  # other DDL statement intact. Unmatched or duplicate substitutions must fail.
  {
    if [[ -n ${2:-} ]]; then printf '%s\n' "$2"; fi
    echo '__DUMP__'
    client pg_dump -w -s --no-owner --no-acl -d "service=$1"
  } | awk -F '\t' '
    !dump && $0=="__DUMP__" {dump=1; next}
    !dump {if (NF!=2) exit 1; replacement[$1]=$2; next}
    /^\\(un)?restrict / || /^-- Dumped from database version / {next}
    {
      original=$0; comma=sub(/,$/, "", original)
      if (original in replacement) {
        print replacement[original] (comma ? "," : "")
        seen[original]++
      } else print $0
    }
    END {for (line in replacement) if (seen[line]!=1) exit 1}
  ' | sha256sum
}

compare() {
  local left right checks
  phase=schema
  checks=$(equivalent_checks)
  left=$(schema_digest "$source_service" "$checks")
  right=$(schema_digest "$target_service")
  [[ $left == "$right" ]]
  phase=contents
  left=$(query "$source_service" -f verify.sql | sha256sum)
  right=$(query "$target_service" -f verify.sql | sha256sum)
  [[ $left == "$right" ]]
}

phase=isolation
origin=$(identity "$source_service")
destination=$(identity "$target_service")
[[ -n $origin && -n $destination && $origin != "$destination" ]]

if [[ $mode != --verify ]]; then
  phase=empty-target
  [[ $(query "$target_service" -c "SELECT
      NOT EXISTS (SELECT FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname NOT IN ('public','information_schema'))
      AND NOT EXISTS (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace)
      AND NOT EXISTS (SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace)
      AND NOT EXISTS (SELECT FROM pg_type WHERE typnamespace='public'::regnamespace)
      AND NOT EXISTS (SELECT FROM pg_extension WHERE extname <> 'plpgsql')
      AND NOT EXISTS (SELECT FROM pg_largeobject_metadata)") == t ]]
fi

phase=source
[[ $(query "$source_service" -c "SELECT to_regclass('public._prisma_migrations') IS NOT NULL
      AND NOT EXISTS (SELECT FROM pg_largeobject_metadata)") == t ]]

if [[ $mode == --dry-run ]]; then
  phase=dump
  client pg_dump -w -Fc -d "service=$source_service" | client pg_restore --file=/dev/null
elif [[ $mode == --restore ]]; then
  phase=restore
  client pg_dump -w -Fc -d "service=$source_service" |
    client pg_restore -w --exit-on-error --single-transaction --no-owner --no-acl \
      -d "service=$target_service" >/dev/null
  compare
else
  compare
fi
trap - EXIT
printf 'PostgreSQL 16 %s %s OK\n' "$stage" "$mode"
