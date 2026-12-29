#!/bin/bash
# Run from an extracted git archive of this directory, over IAP.
set -euo pipefail
stage=${1:?Expected prod or staging}
case "$stage" in
  prod) domain=lazuli.fisklagarto.com.br ;;
  staging) domain=staging.lazuli.fisklagarto.com.br ;;
  *) exit 2 ;;
esac
test "$(hostname -s)" = "lazuli-$stage-vm"
if [[ $stage == prod ]]; then
  web=$(docker ps -q --filter label=com.docker.compose.service=web)
  test -n "$web" && test "$(wc -l <<<"$web")" = 1
  docker exec "$web" grep -Fq 'trusted_proxies static 172.30.0.1/32' /app/infra/deploy/gcp/Caddyfile || {
    echo 'Activate the updated production web runtime before installing direct HTTPS.' >&2
    exit 1
  }
  address=$(docker inspect -f '{{(index .NetworkSettings.Networks "lazuli-web").IPAddress}}' "$web")
  install -d -m 0755 /opt/lazuli-direct
  printf '%s' "$address" >/opt/lazuli-direct/upstream.new
  mv -f /opt/lazuli-direct/upstream.new /opt/lazuli-direct/upstream
fi
image=$(cd /opt/lazuli && python3 -B prepare.py image)
# Extract the same pinned Caddy binary as the app without reading the running container.
container=$(docker create "$image")
trap 'docker rm "$container" >/dev/null' EXIT
docker cp "$container:/usr/bin/caddy" ./caddy
export DOMAIN=$domain STAGE=$stage
./caddy validate --config Caddyfile
if [[ $stage == prod ]]; then
  # Reach the website through the new rules before they receive any traffic.
  cat >Caddyfile.trial <<'TRIAL'
{
	admin off
	auto_https off
}
http://:18181 {
	bind 127.0.0.1
	import prod.caddy
}
TRIAL
  ./caddy run --config Caddyfile.trial >/dev/null 2>&1 &
  trial=$!
  code=$(curl -s -o /dev/null -w '%{http_code}' --retry 10 --retry-connrefused --retry-delay 1 \
    --max-time 15 -H "Host: $domain" http://127.0.0.1:18181/login) || true
  kill "$trial"
  wait "$trial" || true
  test "$code" = 200
fi
dir=/opt/lazuli-direct
install -d -m 0755 "$dir"
install -m 0755 caddy "$dir/caddy.next"
mv "$dir/caddy.next" "$dir/caddy"
install -m 0644 Caddyfile "$stage.caddy" "$dir/"
cat >/etc/systemd/system/lazuli-direct.service <<UNIT
[Unit]
After=network-online.target
Wants=network-online.target
[Service]
WorkingDirectory=$dir
Environment=DOMAIN=$domain STAGE=$stage GOMAXPROCS=1 GOMEMLIMIT=48MiB HOME=/var/lib/lazuli-direct
StateDirectory=lazuli-direct
StateDirectoryMode=0700
DynamicUser=yes
User=lazuli-direct
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
IPAddressDeny=169.254.0.0/16
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
ExecStart=$dir/caddy run --config $dir/Caddyfile
# On stop, Caddy closes its ports and then waits for the answers in progress.
TimeoutStopSec=150
Restart=always
RestartSec=5
[Install]
WantedBy=multi-user.target
UNIT
wait_for_port() {
  local pid
  for _ in {1..60}; do
    pid=$(systemctl show -p MainPID --value "$1")
    if ss -Hltnp 'sport = :443' | grep -q "pid=$pid,"; then return; fi
    sleep 1
  done
  echo "$1 did not open port 443" >&2
  return 1
}
# Caddy shares its ports between processes. A second one answers while the main one restarts.
handover=lazuli-direct-handover.service
cp /etc/systemd/system/lazuli-direct.service "/run/systemd/system/$handover"
systemctl daemon-reload
systemctl enable lazuli-direct.service
if systemctl is-active --quiet lazuli-direct.service; then
  # Connections still in the queue of the closing process go to the other one.
  sysctl -q -w net.ipv4.tcp_migrate_req=1
  systemctl start "$handover"
  wait_for_port "$handover"
fi
systemctl restart lazuli-direct.service
# If this one does not open its port, the script stops here and the other keeps answering.
wait_for_port lazuli-direct.service
systemctl stop "$handover"
test "$(curl -o /dev/null -w '%{http_code}' --retry 60 --retry-connrefused --retry-delay 1 --max-time 3 -fsS -H "Host: $domain" http://127.0.0.1/healthz)" = 200

if [[ $stage == prod ]]; then
  install -m 0644 http_errors.py "$dir/"
  cat >/etc/systemd/system/lazuli-http-errors.service <<'UNIT'
[Unit]
After=lazuli-direct.service
Wants=lazuli-direct.service
[Service]
Environment=PYTHONPATH=/opt/lazuli
ExecStart=/usr/bin/python3 -B /opt/lazuli-direct/http_errors.py
DynamicUser=yes
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
Restart=always
RestartSec=60
[Install]
WantedBy=multi-user.target
UNIT
  systemctl daemon-reload
  systemctl enable lazuli-http-errors.service
  systemctl restart lazuli-http-errors.service
fi
