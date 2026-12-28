#!/bin/bash
# Test the actual route order without binding public ports or requesting certificates.
set -euo pipefail
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'if [[ -n ${pid:-} ]]; then kill "$pid" || true; wait "$pid" || true; fi; rm -rf "$tmp"' EXIT
export DOMAIN=example.invalid
for STAGE in prod staging; do
  export STAGE
  caddy adapt --config Caddyfile --validate |
    jq 'del(.apps.tls) | .apps.http.servers |= with_entries(select(.value.listen == [":80"]))
      | .apps.http.servers[].listen = ["127.0.0.1:18681"]
      | .apps.http.servers[].automatic_https = {"disable":true}' >"$tmp/http.json"
  caddy run --config "$tmp/http.json" &
  pid=$!
  request() {
    curl -sS --retry 3 --retry-delay 1 --retry-connrefused -H "Host: $DOMAIN" -o /dev/null "$@"
  }
  test "$(request -w '%{http_code}' http://127.0.0.1:18681/healthz)" = 200
  test "$(request -w '%{http_code} %{redirect_url}' 'http://127.0.0.1:18681/login?q=1')" = "308 https://$DOMAIN/login?q=1"
  kill "$pid"
  wait "$pid" || true
  unset pid
done
