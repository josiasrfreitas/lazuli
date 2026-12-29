#!/bin/bash
# Ubuntu 24.04 with docker.io, docker-compose-v2, iptables and python3.
# Prepares the host while the current release serves. Nothing here may stop it.
set -euo pipefail
cd "$(dirname "$0")"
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
# Each image takes about 3.5 GB of a 30 GB disk. Keep the current and the rollback ones.
keep=$(jq -r .image config.json /opt/lazuli/config.json /opt/lazuli-releases/previous/config.json 2>/dev/null || true)
docker image ls --digests --format '{{.Repository}}@{{.Digest}}' "${image%%@*}" | sort -u |
  while read -r stored; do
    grep -qxF "$stored" <<<"$keep" || docker image rm "$stored" >/dev/null || true
  done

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

if jq -e '.environment != "staging"' config.json >/dev/null; then
  install -m 0644 lazuli-web@.service /etc/systemd/system/
fi
systemctl daemon-reload
bash broker.sh "$1"
