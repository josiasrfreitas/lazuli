#!/bin/bash
# Ubuntu 24.04 with docker.io, docker-compose-v2, iptables and python3.
set -euo pipefail
cd /opt/lazuli
image=$(python3 -B prepare.py image)
# On the 1 GiB staging VM, compress cold pages in RAM, never on the boot disk.
if jq -e '.environment == "staging"' config.json >/dev/null; then
  cat >/etc/systemd/system/lazuli-zram.service <<'UNIT'
[Unit]
Before=lazuli.service
[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/sbin/modprobe zram
ExecStart=/usr/sbin/zramctl /dev/zram0 --size 512M
ExecStart=/sbin/mkswap /dev/zram0
ExecStart=/sbin/swapon /dev/zram0
[Install]
WantedBy=multi-user.target
UNIT
  systemctl daemon-reload
  systemctl enable --now lazuli-zram.service
fi
export DOCKER_CONFIG
DOCKER_CONFIG=$(mktemp -d /run/lazuli-pull.XXXXXX)
trap 'rm -rf "$DOCKER_CONFIG"' EXIT
if ! docker image inspect "$image" >/dev/null 2>&1; then
  python3 -B -c 'import broker; print(broker.host_token())' |
    docker login -u oauth2accesstoken --password-stdin "${image%%/*}"
  docker pull "$image"
fi

for index in 0 1; do
  name=lazuli-web
  if [[ $index == 1 ]]; then name=lazuli-worker; fi
  docker network inspect "$name" >/dev/null 2>&1 ||
    docker network create --opt com.docker.network.bridge.name=lazuli"$index" \
      --subnet="172.30.$index.0/28" --gateway="172.30.$index.1" "$name"
  test "$(docker network inspect -f '{{index .Options "com.docker.network.bridge.name"}}' "$name")" = "lazuli$index"
  test "$(docker network inspect -f '{{.EnableIPv6}}' "$name")" = false
done

cat >/etc/systemd/system/lazuli-broker.service <<'UNIT'
[Unit]
After=docker.service
Requires=docker.service
[Service]
WorkingDirectory=/opt/lazuli
ExecStart=/usr/bin/python3 -B broker.py
DynamicUser=yes
NoNewPrivileges=true
ProtectSystem=strict
Restart=always
RestartSec=5
UNIT
cat >/etc/systemd/system/lazuli.service <<'UNIT'
[Unit]
After=network-online.target docker.service lazuli-broker.service
Wants=network-online.target lazuli-broker.service
Requires=docker.service
PartOf=docker.service
[Service]
Type=notify
NotifyAccess=all
WorkingDirectory=/opt/lazuli
RuntimeDirectory=lazuli
RuntimeDirectoryMode=0700
ExecStart=/bin/bash runtime.sh start
ExecStopPost=/bin/bash runtime.sh stop
TimeoutStartSec=300
TimeoutStopSec=390
Restart=on-failure
RestartSec=20
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable lazuli.service
systemctl restart lazuli-broker.service
systemctl restart lazuli.service
