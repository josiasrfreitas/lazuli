#!/usr/bin/env bash
# Executed as root under flock via IAP. stdin contains the versioned runtime archive.
set -euo pipefail
umask 022
test -f /var/lib/lazuli/host-ready
releases=/opt/lazuli-releases
current=/opt/lazuli
previous=$releases/previous
install -d -m 0755 "$releases"
next=$(mktemp -d "$releases/release.XXXXXXXX")
chmod 0755 "$next"
if [[ $2 == rollback ]]; then
  digest=$(base64 -d <<<"$1" | jq -er .image)
  jq -e --arg image "$digest" '.image == $image' "$previous/config.json" >/dev/null
  cp -a "$previous/." "$next/"
  rm -f "$next/activated"
  jq '.enableWorker = false' "$previous/config.json" >"$next/config.json"
else
  tar --extract --no-same-owner --file=- --directory="$next"
  base64 -d <<<"$1" >"$next/config.json"
fi
test -f "$next/bootstrap.sh"
(cd "$next" && python3 -B prepare.py image >/dev/null)
next_image=$(jq -er .image "$next/config.json")
domain=$(jq -er .domain "$next/config.json")

link_release() {
  ln -sfn "$1" "$2.new"
  mv -Tf "$2.new" "$2"
}

if [[ -L $current ]]; then
  old=$(readlink -e "$current")
  old_image=$(jq -er .image "$old/config.json")
  if [[ -f /etc/systemd/system/lazuli.service ]]; then
    systemctl disable --now lazuli.service
  fi
  if [[ -f $old/activated && $old_image != "$next_image" ]]; then
    link_release "$old" "$previous"
  fi
else
  test ! -e "$current"
fi

# Never restart a previous consumer automatically, even on reboot.
stop_failed_release() {
  systemctl disable --now lazuli.service || true
  echo "Activation failed. Verify VM shutdown and worker disconnection before recovery." >&2
}
trap stop_failed_release ERR
link_release "$next" "$current"
bash "$current/bootstrap.sh"
if jq -e '.environment == "staging"' "$next/config.json" >/dev/null; then
  docker exec lazuli-worker-1 test -f /tmp/lazuli-worker-ready
else
  curl --fail --silent --show-error --max-time 15 -H "Host: $domain" \
    http://127.0.0.1:8181/login -o /dev/null
fi
touch "$next/activated"
trap - ERR
