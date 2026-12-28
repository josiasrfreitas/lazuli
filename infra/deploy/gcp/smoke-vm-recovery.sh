#!/usr/bin/env bash
# sudo bash infra/deploy/gcp/smoke-vm-recovery.sh LOCAL_CLOUD_RUN_IMAGE
# Real worker, local Lite and synthetic object storage. No published ports or production env.
set -euo pipefail
umask 077
image=${1:?local application image}
docker image inspect "$image" >/dev/null
dir=$(mktemp -d /run/lazuli-recovery.XXXXXXXX)
net=${dir##*/}
net=${net,,}
net=${net//./-}
label=lazuli.recovery=$net
cleanup() {
  set +e
  for id in $(docker ps -aq --filter "label=$label"); do docker rm -fv "$id" >/dev/null; done
  docker network rm "$net" >/dev/null
  rm -rf "$dir"
}
trap cleanup EXIT
trap 'exit 124' INT TERM
docker network create --internal --label "$label" "$net" >/dev/null
[[ $(docker network inspect "$net" --format '{{.Internal}}') == true ]]
gcs=fsouza/fake-gcs-server@sha256:3730da0e31f7e5186a90ec4899dc2c336104e7599df400411392ef17e684c31f
lite=ghcr.io/hatchet-dev/hatchet/hatchet-lite:latest@sha256:f0831ddb9163206ce7eb181a5c18618b51a74b45e9c71196d2ac2f56c159361f
run=(docker run --pull never -d --network "$net" --label "$label" --security-opt no-new-privileges --log-driver local --log-opt max-size=2m --log-opt max-file=2)

for dep in "$gcs" "$lite" postgres:16-alpine; do
  docker image inspect "$dep" >/dev/null 2>&1 || docker pull "$dep" >/dev/null
done
pg=$net-pg
litehost=$net-hatchet
adc=$net-adc
"${run[@]}" --name $pg --memory 480m \
  -e POSTGRES_DB=hatchet -e POSTGRES_USER=trial -e POSTGRES_PASSWORD=synthetic \
  postgres:16-alpine -c shared_buffers=16MB -c max_connections=130 -c work_mem=1MB >/dev/null
for n in {1..25}; do
  docker exec $pg pg_isready -h 127.0.0.1 -U trial -d hatchet >/dev/null && break
  sleep 1
done
docker exec $pg pg_isready -h 127.0.0.1 -U trial -d hatchet >/dev/null
"${run[@]}" --name $litehost --memory 512m --tmpfs /config:rw,size=8m \
  -e GOMAXPROCS=1 -e GOMEMLIMIT=340MiB \
  -e "DATABASE_URL=postgresql://trial:synthetic@$pg:5432/hatchet?sslmode=disable" \
  -e SERVER_URL=http://$litehost:8888 -e SERVER_AUTH_COOKIE_DOMAIN=$litehost:8888 \
  -e SERVER_AUTH_COOKIE_INSECURE=t -e SERVER_AUTH_SET_EMAIL_VERIFIED=t \
  -e SERVER_GRPC_BIND_ADDRESS=0.0.0.0 -e SERVER_GRPC_PORT=7077 -e SERVER_GRPC_INSECURE=t \
  -e SERVER_GRPC_BROADCAST_ADDRESS=$litehost:7077 "$lite" >/dev/null
  openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj '/CN=storage.googleapis.com' \
    -addext 'subjectAltName=DNS:storage.googleapis.com' -keyout "$dir/trial-gcs.key" \
    -out "$dir/ca.pem" 2>/dev/null
  chmod 644 "$dir/ca.pem"
  "${run[@]}" --name $net-gcs --network-alias storage.googleapis.com --memory 256m \
    --user 0:0 -v "$dir/ca.pem:/trial.crt:ro" -v "$dir/trial-gcs.key:/trial.key:ro" \
    -e GOMEMLIMIT=155MiB -e GOMAXPROCS=1 "$gcs" -scheme https -port 443 \
    -public-host storage.googleapis.com -external-url https://storage.googleapis.com \
    -cert-location /trial.crt -private-key-location /trial.key >/dev/null
  cat >"$dir/storage.env" <<ENV
STORAGE_PROVIDER=gcs
GCS_BUCKET=lazuli-prod-smoke
GCE_METADATA_HOST=$adc:8102
GCE_METADATA_IP=$adc:8102
METADATA_SERVER_DETECTION=assume-present
GOOGLE_CLOUD_PROJECT=trial-isolated
NODE_EXTRA_CA_CERTS=/tmp/isolated-ca.pem
ENV
  cp "$dir/storage.env" "$dir/deps.env"
  "${run[@]}" --name $adc --memory 128m --cap-drop ALL \
    --env-file "$dir/storage.env" -v "$dir/ca.pem:/tmp/isolated-ca.pem:ro" \
    --entrypoint node "$image" -e '
      require("node:http").createServer((req,res)=>{
        if(req.headers["metadata-flavor"]!=="Google" ||
           req.url.split("?")[0]!=="/computeMetadata/v1/instance/service-accounts/default/token"){
          res.writeHead(404).end(); return;
        }
        res.writeHead(200,{"Metadata-Flavor":"Google","Content-Type":"application/json"});
        res.end(JSON.stringify({access_token:"synthetic",expires_in:3600,token_type:"Bearer"}));
      }).listen(8102)' >/dev/null
  docker exec $adc node --input-type=module -e '
    for(let i=0; i<25; ++i){
      const res=await fetch("https://storage.googleapis.com/storage/v1/b?project=trial-isolated",
        {method:"POST",headers:{"content-type":"application/json"},
         body:JSON.stringify({name:"lazuli-prod-smoke"})}).catch(()=>null);
      if(res?.ok){console.log("Synthetic GCS bucket created");process.exit(0)}
      await new Promise(r=>setTimeout(r,500));
    }
    throw new Error("GCS bucket unavailable")'
for n in {1..65}; do
  docker exec $litehost wget -q --spider http://127.0.0.1:8888/api/ready 2>/dev/null && break
  sleep 1
done
docker exec $litehost wget -q --spider http://127.0.0.1:8888/api/ready
tenant=$(docker exec $pg psql -U trial -d hatchet -Atc "SELECT id FROM \"Tenant\" WHERE slug='default' LIMIT 1")
[[ $tenant =~ ^[a-f0-9-]{36}$ ]]

token=$(docker exec "$litehost" /hatchet-admin token create --config /config --tenant-id "$tenant" 2>&1 |
  grep -Eo 'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+' | tail -1)
test -n "$token"
cat >>"$dir/deps.env" <<ENV
HATCHET_CLIENT_NAMESPACE=lazuli-prod
HATCHET_CLIENT_HOST_PORT=$litehost:7077
HATCHET_CLIENT_API_URL=http://$litehost:8888
HATCHET_CLIENT_TLS_STRATEGY=none
HATCHET_CLIENT_TOKEN=$token
ENV
appdb="postgresql://trial:synthetic@$pg:5432/lazuli_prod?sslmode=disable"
docker exec "$pg" createdb -U trial lazuli_prod
cat >>"$dir/deps.env" <<ENV
DATABASE_URL=$appdb
LAZULI_ENV=prod
LAZULI_DB_POOL_MAX=2
LAZULI_WORKER_READY_FILE=/tmp/lazuli-worker-ready
APP_URL=https://trial.invalid
BETTER_AUTH_URL=https://trial.invalid
BETTER_AUTH_SECRET=synthetic-isolated-test-only-0000000000
EMAIL_FROM=noreply@trial.invalid
RESEND_API_KEY=synthetic
SENTRY_WORKER_DSN=
SENTRY_WEB_DSN=
ENV
echo "Applying migrations to isolated PostgreSQL"
docker run --rm --pull never --network "$net" --label "$label" --memory 512m \
  -e DATABASE_URL="$appdb" -w /app/packages/db --entrypoint node "$image" \
  node_modules/prisma/build/index.js migrate deploy >/dev/null
sql() { docker exec -i "$pg" psql -XqAt -U trial -d lazuli_prod -v ON_ERROR_STOP=1 "$@"; }
sql <<'SQL'
INSERT INTO "User" (id,name,email,role,updated_at) VALUES
('11111111-1111-4111-8111-111111111111','Trial','trial@trial.invalid','ADMIN',now());
CREATE FUNCTION hold_trial() RETURNS trigger AS $$
BEGIN
  PERFORM pg_sleep(120);
  RAISE EXCEPTION 'trial timeout';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER stop_before_commit BEFORE UPDATE OF completed_at ON generated_artifacts
FOR EACH ROW WHEN (NEW.completed_at IS NOT NULL) EXECUTE FUNCTION hold_trial();
SQL
start_worker() {
  worker=$("${run[@]}" --memory 900m --cap-drop ALL --env-file "$dir/deps.env" \
    -v "$dir/ca.pem:/tmp/isolated-ca.pem:ro" "$image" worker)
  for n in {1..40}; do
    if docker exec "$worker" test -f /tmp/lazuli-worker-ready 2>/dev/null; then return; fi
    sleep 1
  done
  echo 'Worker readiness timeout' >&2; exit 1
}
create_export() {
  sql -c "INSERT INTO generated_artifacts(id,kind,requested_by_id,updated_at,expires_at,export_request)
    VALUES(gen_random_uuid(),'TABLE_XLSX','11111111-1111-4111-8111-111111111111',now(),now()+interval '1 day',
    '{\"source\":{\"listing\":\"Alunos\",\"filters\":{\"page\":1,\"pageSize\":25}},\"criteria\":[]}') RETURNING id"
}
dispatch() {
  [[ $1 =~ ^[a-f0-9-]{36}$ ]]
  docker exec -w /app/packages/integrations -e ARTIFACT_ID="$1" "$worker" \
    node --import tsx --input-type=module -e '
      import {getHatchetClient} from "./src/hatchet.ts";
      const client=await getHatchetClient();
      await client.runNoWait("table-export",{artifactId:process.env.ARTIFACT_ID});
      process.exit(0)'
}
wait_sql() {
  for n in {1..35}; do
    [[ $(sql -c "$1") == t ]] && return
    sleep 1
  done
  echo "Timed out waiting for $2" >&2; exit 1
}
object_state() {
  docker exec -e WANT="$2" -e KEY="$(sql -c "SELECT storage_object FROM generated_artifacts WHERE id='$1'")" \
    "$adc" node --input-type=module -e '
      if(!process.env.KEY) throw Error("No object reservation");
      const url="https://storage.googleapis.com/storage/v1/b/lazuli-prod-smoke/o/"+encodeURIComponent(process.env.KEY);
      for(let n=0;n<12;n++){
        const response=await fetch(url);
        if(response.status===Number(process.env.WANT))process.exit(0);
        await new Promise(r=>setTimeout(r,500));
      }
      throw Error("Unexpected object state")'
}
start_worker
first=$(create_export)
dispatch "$first"
sleeping="datname='lazuli_prod' AND wait_event='PgSleep' AND query ILIKE '%generated_artifacts%'"
wait_sql "SELECT EXISTS(SELECT FROM pg_stat_activity WHERE $sleeping)" "upload before publication"
object_state "$first" 200
docker kill --signal KILL "$worker" >/dev/null
[[ $(docker wait "$worker") == 137 ]]
sql -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE $sleeping" >/dev/null
sql -c 'DROP TRIGGER stop_before_commit ON generated_artifacts'
[[ $(sql -c "SELECT completed_at IS NULL AND failed_at IS NULL AND started_at IS NOT NULL FROM generated_artifacts WHERE id='$first'") == t ]]
echo 'Interrupted after upload and before commit. Advancing synthetic reservation beyond 20 minutes.'
sql -c "UPDATE generated_artifacts SET started_at=now()-interval '30 minutes' WHERE id='$first'"
start_worker
dispatch "$first"
wait_sql "SELECT completed_at IS NULL AND failed_at IS NOT NULL AND error_code='EXPORT_INTERRUPTED' FROM generated_artifacts WHERE id='$first'" recovery
object_state "$first" 404
second=$(create_export)
dispatch "$second"
wait_sql "SELECT completed_at IS NOT NULL AND failed_at IS NULL FROM generated_artifacts WHERE id='$second'" publication
object_state "$second" 200
[[ $(sql -c "SELECT count(*) FROM generated_artifacts WHERE completed_at IS NOT NULL") == 1 ]]
echo 'PASS: interrupted export failed safely, orphan deleted, fresh export published once. Explicit redispatch, no automatic retry assumed.'
