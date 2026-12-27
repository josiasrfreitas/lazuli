#!/usr/bin/env bash
# Exercise the Compose entrypoint and production Host offline, without cloud credentials.
set -euo pipefail
export IMAGE=${1:?Pass a local Linux amd64 cloud-run image}
vm=infra/deploy/gcp/vm
tmp=$(mktemp -d "$PWD/.smoke-vm.XXXXXXXX")
cleanup() {
  if [[ -n ${container:-} ]]; then docker rm -f "$container" >/dev/null; fi
  rm -f "$tmp/env.json" "$tmp/Caddyfile"
  rmdir "$tmp"
}
trap cleanup EXIT
sed 's/LOAD_BALANCER_IP/192.0.2.10/g' "$vm/Caddyfile" > "$tmp/Caddyfile"
cat > "$tmp/env.json" <<'JSON'
{
  "LAZULI_ENV":"prod", "PORT":"8181", "APP_URL":"https://lazuli.fisklagarto.com.br",
  "BETTER_AUTH_URL":"https://lazuli.fisklagarto.com.br",
  "BETTER_AUTH_SECRET":"synthetic-test-only-auth-secret-00000000",
  "DATABASE_URL":"postgresql://lazuli_prod_runtime:synthetic@127.0.0.1/lazuli_prod",
  "STORAGE_PROVIDER":"gcs", "GCS_BUCKET":"lazuli-prod-smoke",
  "HATCHET_CLIENT_NAMESPACE":"lazuli-prod", "HATCHET_CLIENT_TOKEN":"synthetic",
  "GOOGLE_MAPS_BROWSER_KEY":"synthetic", "EMAIL_FROM":"noreply@smoke.invalid",
  "RESEND_API_KEY":"synthetic"
}
JSON
chmod 644 "$tmp/env.json" "$tmp/Caddyfile"
config=$(docker compose -f "$vm/compose.yaml" config --format json)
jq -e '.services | keys == ["web"]' <<<"$config" >/dev/null
entry=$(jq -er '.services.web.entrypoint[2]' <<<"$config")
container=$(docker run --pull never -d --platform linux/amd64 --network none --memory 2g \
  --cap-drop ALL --user 1000:1000 --security-opt no-new-privileges \
  -v "$tmp/env.json:/run/env.json:ro" -v "$tmp/Caddyfile:/app/infra/deploy/gcp/Caddyfile:ro" \
  --entrypoint node "$IMAGE" -e "$entry" web)
docker run --pull never --rm -i --platform linux/amd64 --network "container:$container" \
  --entrypoint node "$IMAGE" --input-type=module - <<'JS'
import assert from 'node:assert/strict';
import http from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
function send(body) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1', port: 8181, method: body ? 'POST' : 'GET',
      path: body ? '/api/trpc/admissions.placementUpload' : '/login',
      headers: { Host: 'lazuli.fisklagarto.com.br', 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(90000)
    }, res => { res.resume(); resolve(res.statusCode); });
    req.on('error', reject);
    req.end(body);
  });
}
for (let i = 0; i < 60; i++) {
  if (await send().catch(() => 0) === 200) break;
  await delay(500);
}
assert.equal(await send(), 200);
const body = Buffer.from(JSON.stringify({json:{base64:Buffer.alloc(50*1024*1024,97).toString('base64')}}));
assert.deepEqual(await Promise.all([send(body), send(body)]), [401,401]);
console.log('PASS: VM login and two simultaneous unauthenticated 50 MiB uploads');
JS
docker exec "$container" cat /sys/fs/cgroup/memory.peak
