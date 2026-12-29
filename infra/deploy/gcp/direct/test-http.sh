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

# Emulate the web bridge with loopback and replace Next with a header echo.
export DOMAIN=lazuli.fisklagarto.com.br
sed -e 's/172.30.0.1\/32/127.0.0.1\/32/' \
  -e 's/:8181/:18682/' -e 's/:3000/:18683/' -e '/^http:.*{/a\
  bind 127.0.0.1
' ../vm/Caddyfile >"$tmp/Caddyfile"
cat >>"$tmp/Caddyfile" <<'EOF2'

http://:18681 {
  bind 127.0.0.1
  import prod.caddy
}
http://:18683 {
  bind 127.0.0.1
  respond "{http.request.header.X-Forwarded-For}"
}
EOF2
sed "s|/opt/lazuli-direct/upstream}:8181|$tmp/upstream}:18682|" prod.caddy >"$tmp/prod.caddy"
printf '127.0.0.1' >"$tmp/upstream"
caddy run --config "$tmp/Caddyfile" &
pid=$!
# The client reaches the front proxy over loopback. Never trust its supplied IP.
test "$(curl -sS --retry 3 --retry-delay 1 --retry-connrefused -H "Host: $DOMAIN" \
  -H 'X-Forwarded-For: 203.0.113.99' http://127.0.0.1:18681/login)" = 127.0.0.1
test "$(curl -fsS -H "Host: $DOMAIN" -H 'X-Forwarded-For: 203.0.113.42' \
  http://127.0.0.1:18682/login)" = 203.0.113.42
