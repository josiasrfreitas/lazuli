#!/usr/bin/env bash
set +x
set -euo pipefail
umask 077
image=postgres:16-alpine
work=$(mktemp -d "$PWD/.rehearsal.XXXXXXXX")
network="lazuli-rehearsal-$(openssl rand -hex 8)"
containers=()
cleanup() {
  for id in "${containers[@]-}"; do [[ -z $id ]] || docker rm -fv "$id" >/dev/null; done
  docker network rm "$network" >/dev/null
  for file in password pass server.key server.crt services same wrong unsafe; do
    [[ ! -f $work/$file ]] || unlink "$work/$file"
  done
  rmdir "$work"
}
docker network create --internal "$network" >/dev/null
trap cleanup EXIT
openssl rand -hex 20 > "$work/password"
printf '*:*:*:*:%s\n' "$(cat "$work/password")" > "$work/pass"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=source \
  -addext "subjectAltName=DNS:source,DNS:target" \
  -keyout "$work/server.key" -out "$work/server.crt" >/dev/null 2>&1

roles=(source target)
if [[ -n ${ADMIN_TEST_IMAGE:-} ]]; then roles+=(admin); fi
for role in "${roles[@]}"; do
  cat >> "$work/services" <<CFG
[lazuli_staging_$role]
host=$role
user=postgres
dbname=lazuli_staging
sslrootcert=/test/server.crt
sslmode=verify-full
CFG
  root=postgres
  if [[ $role == admin ]]; then root=fixture_root; fi
  id=$(docker run -d --pull=never --network "$network" --network-alias "$role" \
    --mount "type=bind,src=$work,dst=/test,readonly" --tmpfs /var/lib/postgresql/data \
    -e POSTGRES_USER="$root" -e POSTGRES_PASSWORD_FILE=/test/password -e POSTGRES_DB=lazuli_staging \
    "$image" bash -ec '
      cp /test/server.key /test/server.crt /test/password /tmp/
      chmod 600 /tmp/server.key
      chown postgres /tmp/server.key /tmp/server.crt /tmp/password
      exec docker-entrypoint.sh postgres -c ssl=on -c ssl_cert_file=/tmp/server.crt -c ssl_key_file=/tmp/server.key
    ')
  containers+=("$id")
done

for id in "${containers[@]}"; do
  for wait in {1..60}; do
    if docker exec "$id" pg_isready -h 127.0.0.1 -U postgres -d lazuli_staging >/dev/null; then break; fi
    sleep 1
  done
  docker exec "$id" pg_isready -h 127.0.0.1 -U postgres -d lazuli_staging >/dev/null
done

sql() {
  docker exec -i "${containers[$1]}" psql -Xq -v ON_ERROR_STOP=1 -U "${fixture_user:-postgres}" -d lazuli_staging
}
sql 0 <<'SQL'
CREATE EXTENSION pg_trgm;
CREATE EXTENSION btree_gist;
CREATE TABLE _prisma_migrations(id serial PRIMARY KEY, name text NOT NULL);
CREATE TABLE "Contract"(discount numeric, flag boolean,
  CONSTRAINT "Contract_scholarship_check" CHECK(discount BETWEEN 0 AND 100 AND flag));
CREATE TABLE "EmployeeProfile"(employment_type varchar(30)
  CONSTRAINT "EmployeeProfile_employment_type_check" CHECK (employment_type IN ('CLT','PJ')));
CREATE TABLE child(parent int REFERENCES _prisma_migrations, payload jsonb);
INSERT INTO _prisma_migrations(name) VALUES ('synthetic-do-not-print');
INSERT INTO child VALUES (1, '{"demo":true}');
SQL

run() {
  docker run --rm --pull=never --network "$network" \
    --mount "type=bind,src=$work,dst=/test,readonly" \
    --mount "type=bind,src=$PWD/infra/migration/postgres,dst=/tool,readonly" \
    -e PGSERVICEFILE=/test/${config:-services} -e PGPASSFILE=/test/pass -e LAZULI_ENV=staging \
    "$image" bash /tool/run.sh "$@"
}
reject() {
  local expected=$1 output
  shift
  if output=$(run "$@" 2>&1); then exit 1; fi
  [[ $output == *"$expected"* && $output != *"synthetic-do-not-print"* ]]
}

sed 's/host=target/host=source/' "$work/services" > "$work/same"
config=same reject isolation --restore
sed 's/dbname=lazuli_staging/dbname=postgres/' "$work/services" > "$work/wrong"
config=wrong reject isolation --restore
sed 's/verify-full/disable/' "$work/services" > "$work/unsafe"
config=unsafe reject configuration --restore
run
run --restore
run --verify
reject empty-target --restore
sql 1 <<'SQL'
ALTER TABLE "Contract" DROP CONSTRAINT "Contract_scholarship_check";
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_scholarship_check" CHECK(discount BETWEEN 0 AND 99 AND flag);
SQL
reject schema --verify
sql 1 <<'SQL'
ALTER TABLE "Contract" DROP CONSTRAINT "Contract_scholarship_check";
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_scholarship_check" CHECK(discount BETWEEN 0 AND 100 AND flag);
SQL
run --verify
sql 1 <<< "UPDATE child SET payload='{}';"
reject contents --verify
sql 1 <<< "UPDATE child SET payload='{\"demo\":true}'; SELECT setval('_prisma_migrations_id_seq', 99);" >/dev/null
reject contents --verify
sql 1 <<< "ALTER TABLE child DROP CONSTRAINT child_parent_fkey;"
reject schema --verify
if [[ -n ${ADMIN_TEST_IMAGE:-} ]]; then
  fixture_user=fixture_root sql 2 <<'SQL'
CREATE ROLE postgres NOSUPERUSER CREATEDB CREATEROLE LOGIN;
DO $$ BEGIN EXECUTE format('ALTER ROLE postgres PASSWORD %L',trim(pg_read_file('/tmp/password'), E'\n')); END $$;
ALTER DATABASE lazuli_staging OWNER TO postgres;
SQL
  address=$(docker inspect --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "${containers[2]}")
  docker run --rm --pull=never --platform=linux/amd64 --network "$network" \
    --mount "type=bind,src=$work,dst=/test,readonly" \
    --mount "type=bind,src=$PWD/infra/migration/postgres,dst=/app/infra/migration/postgres,readonly" \
    --user 0 -e DB_TEST_HOST="$address" --entrypoint bash "$ADMIN_TEST_IMAGE" -ec '
      export SERVER_CA="$(cat /test/server.crt)" LAZULI_ENV=staging
      export ADMIN_URL="postgresql://postgres:$(cat /test/password)@$DB_TEST_HOST:5432/lazuli_staging"
      export MIGRATION_URL="postgresql://lazuli_staging_owner:$(openssl rand -hex 20)@$DB_TEST_HOST:5432/lazuli_staging"
      export DATABASE_URL="postgresql://lazuli_staging_runtime:$(openssl rand -hex 20)@$DB_TEST_HOST:5432/lazuli_staging"
      node infra/migration/postgres/admin.mjs
      if node infra/migration/postgres/admin.mjs 2>/dev/null; then exit 1; fi
    '
  fixture_user=fixture_root sql 2 <<'SQL'
SET ROLE lazuli_staging_owner;
CREATE EXTENSION pg_trgm;
CREATE EXTENSION btree_gist;
CREATE TABLE example(id serial);
SET ROLE lazuli_staging_runtime;
INSERT INTO example DEFAULT VALUES;
UPDATE example SET id = 5;
DELETE FROM example WHERE id = 5;
SQL
fi
printf 'Ensaio isolado OK\n'
