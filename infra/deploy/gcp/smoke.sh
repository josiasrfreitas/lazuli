#!/usr/bin/env bash
# No network, credentials or published ports. Exercise the image's real entrypoint.
set -euo pipefail
image=${1:?Pass a locally loaded image}
[[ $(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image") == linux/amd64 ]]
environment=${2:-staging}
case "$environment" in
  staging) origin=https://staging.lazuli.fisklagarto.com.br ;;
  prod) origin=https://lazuli.fisklagarto.com.br ;;
  *) exit 2 ;;
esac
args=(--network none --platform linux/amd64 --memory=2g
  -e LAZULI_ENV="$environment" -e PORT=8181
  -e APP_URL="$origin" -e BETTER_AUTH_URL="$origin"
  -e BETTER_AUTH_SECRET=synthetic-test-only-auth-secret-00000000
  -e DATABASE_URL="postgresql://lazuli_${environment}_runtime:synthetic@127.0.0.1/lazuli_$environment"
  -e STORAGE_PROVIDER=gcs -e GCS_BUCKET="lazuli-$environment-smoke"
  -e GOOGLE_MAPS_BROWSER_KEY=synthetic-browser-key
  -e HATCHET_CLIENT_NAMESPACE="lazuli-$environment" -e HATCHET_CLIENT_TOKEN=synthetic
  -e EMAIL_FROM=noreply@smoke.invalid -e RESEND_API_KEY=synthetic)
container=$(docker run -d "${args[@]}" "$image" web)
trap 'docker rm -f "$container" >/dev/null' EXIT
docker exec "$container" node -e '
  const { existsSync } = require("node:fs");
  if (process.env.NODE_ENV !== "production" ||
      ["SENTRY_AUTH_TOKEN", "SENTRY_VERIFY", "AWS_ACCESS_KEY_ID", "GOOGLE_APPLICATION_CREDENTIALS"].some(key => key in process.env) ||
      ["/app/.env", "/app/apps/web/.env", "/app/.git", "/app/infra/gcp", "/run/secrets/sentry_auth_token"].some(existsSync)) {
    throw new Error("Unexpected build input in runtime");
  }
  if (process.env.LAZULI_ENV === "prod" && (!process.env.SENTRY_RELEASE || !process.env.SENTRY_WEB_DSN)) {
    throw new Error("Production telemetry missing");
  }
  const url = "http://127.0.0.1:8181/login";
  (async () => {
    for (let i = 0; i < 60; i++) {
      const response = await fetch(url, { signal: AbortSignal.timeout(3000) }).catch(() => null);
      if (response?.status === 200) return;
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    throw new Error("Web startup failed");
  })()'
# The data scripts of a release are in the image and import without a build.
docker exec "$container" node --input-type=module -e '
  import { accessSync } from "node:fs";
  await import("/app/infra/deploy/registrations-backfill.mjs");
  await import("/app/packages/db/src/adjustment-links.mjs");
  for (const name of ["create-registrations", "link-adjustments"])
    accessSync(`/app/infra/deploy/${name}.mjs`);'
# Run the client in its own memory cgroup, sharing only the isolated loopback.
transfer() {
  docker run --rm -i --network "container:$container" --platform linux/amd64 \
    --entrypoint node "$image" --input-type=module - "$@" < infra/deploy/gcp/transfer-smoke.mjs
}
transfer
docker exec "$container" node -e '
  const fs = require("node:fs");
  if (fs.existsSync("/sys/fs/cgroup/memory.peak"))
    console.log("Web cgroup peak bytes:", fs.readFileSync("/sys/fs/cgroup/memory.peak", "utf8").trim());'
# Rosetta can crash esbuild's Go GC. Limit the workaround to this offline
# worker checks on ARM hosts; deployed workers use the normal Go runtime.
emulation=()
if [[ $(docker info --format '{{.Architecture}}') == aarch64 ]]; then
  emulation=(-e GOMAXPROCS=1 -e GODEBUG=asyncpreemptoff=1 -e GOGC=off)
fi
docker exec "${emulation[@]}" -w /app/apps/worker "$container" node --import tsx --input-type=module -e '
  await import("@lazuli/db");
  await import("@lazuli/worker-handlers");
  await import("@lazuli/integrations/hatchet");
  const { default: assert } = await import("node:assert/strict");
  const { identityOcr } = await import("@lazuli/integrations/identity-ocr");
  const { visionIdentityOcr } = await import("../../packages/integrations/src/vision-ocr.ts");
  const { schoolMapResponse } = await import("../../packages/api/src/addresses/map.ts");
  const { getStorage } = await import("../../packages/storage/src/environment.ts");
  const { searchAddresses } = await import("@lazuli/integrations/address-search");
  const admin = { staffUser: { role: "ADMIN" } };
  const url = path => new Request(process.env.APP_URL + "/api/school-map/" + path);
  assert.equal((await schoolMapResponse({}, url("config"))).status, 401);
  const teacher = { staffUser: { role: "TEACHER" } };
  assert.equal((await schoolMapResponse(teacher, url("config"))).status, 403);
  const config = await schoolMapResponse(admin, url("config"));
  assert.equal(config.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await config.json(), { provider: "google", browserKey: "synthetic-browser-key" });
  for (const path of ["v2/styles/Standard/descriptor", "v2/tiles/vector.basemap/1/0/0"]) {
    assert.equal((await schoolMapResponse(admin, url(path))).status, 404);
  }
  assert.equal(identityOcr(), visionIdentityOcr);
  assert.equal(getStorage().bucket, `lazuli-${process.env.LAZULI_ENV}-smoke`);
  await assert.rejects(searchAddresses("TESTE"), /Address lookup unavailable/);'
if output=$(docker run --rm "${args[@]}" -e CLOUD_SQL_INSTANCE=test:us-central1:test "$image" migrate 2>&1); then
  echo 'Unexpected acceptance of runtime database role by migration job' >&2
  exit 1
fi
[[ "$output" == *'Cloud SQL migration preflight failed.'* ]]
echo 'PASS: login on configured port, worker imports and migration role rejection'
# Confirm both safety interlocks before trying the worker with a fake SDK.
for override in HATCHET_CLIENT_TOKEN= HATCHET_CLIENT_NAMESPACE="lazuli-$environment-ephemeral"; do
  if output=$(docker run --rm "${args[@]}" -e "$override" "$image" worker 2>&1); then
    echo 'Worker accepted an unsafe configuration' >&2
    exit 1
  fi
  [[ "$output" == *"${override%%=*}"* ]]
done
docker run --rm "${args[@]}" "${emulation[@]}" \
  --mount "type=bind,src=$PWD/infra/deploy/gcp/worker-smoke.mjs,dst=/app/packages/integrations/worker-smoke.mjs,readonly" \
  -e NODE_OPTIONS=--import=/app/packages/integrations/worker-smoke.mjs \
  -e LAZULI_WORKER_READY_FILE=/tmp/lazuli-worker-ready "$image" worker
echo 'PASS: worker guards, 8 tasks, 6 schedules, readiness and SIGTERM with offline Hatchet stub'
docker stop --time 12 "$container" >/dev/null
[[ $(docker inspect --format '{{.State.ExitCode}}' "$container") == 0 ]]
docker rm "$container" >/dev/null
container=$(docker run -d --network none --platform linux/amd64 --memory=2g \
  --mount "type=bind,src=$PWD/infra/deploy/gcp/transfer-server.mjs,dst=/tmp/transfer-server.mjs,readonly" \
  -e PORT=8181 --entrypoint /bin/sh "$image" -c \
  'node /tmp/transfer-server.mjs & exec caddy run --config infra/deploy/gcp/Caddyfile')
docker exec "$container" node -e '
  (async () => {
    for (let i = 0; i < 100; i++) {
      const ready = await Promise.all([3000,8181].map(port => new Promise(resolve => {
        const socket = require("node:net").connect(port, "127.0.0.1");
        socket.on("connect", () => { socket.destroy(); resolve(true); });
        socket.on("error", () => resolve(false));
      })));
      if (ready.every(Boolean)) return;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error("Test origin startup failed");
  })()'
transfer --echo
echo 'PASS: h2c, trusted headers, 50 MiB binary and base64 round trips, web shutdown'
