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
  docker exec lazuli-web-1 grep -Fq 'trusted_proxies static 172.30.0.1/32' /app/infra/deploy/gcp/Caddyfile || {
    echo 'Activate the updated production web runtime before installing direct HTTPS.' >&2
    exit 1
  }
fi
image=$(cd /opt/lazuli && python3 -B prepare.py image)
# Extract the same pinned Caddy binary as the app without reading the running container.
container=$(docker create "$image")
trap 'docker rm "$container" >/dev/null' EXIT
docker cp "$container:/usr/bin/caddy" ./caddy
export DOMAIN=$domain STAGE=$stage
./caddy validate --config Caddyfile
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
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
IPAddressDeny=169.254.0.0/16
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
ExecStart=$dir/caddy run --config $dir/Caddyfile
Restart=always
RestartSec=5
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable lazuli-direct.service
systemctl restart lazuli-direct.service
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
