#!/usr/bin/env bash
# Executed as root under flock via IAP. stdin contains the versioned runtime archive.
# The website moves without stopping: the next one starts beside the current one, takes the
# traffic once healthy, and the old one leaves after its last answer. There can be only one
# worker, so it is replaced at the end and its tasks wait in the queue meanwhile.
# E: the recovery below also runs when a command fails inside a function.
set -Eeuo pipefail
umask 022
test -f /var/lib/lazuli/host-ready
releases=/opt/lazuli-releases
current=/opt/lazuli
previous=$releases/previous
webs=/opt/lazuli-web
direct=/opt/lazuli-direct
install -d -m 0755 "$releases" "$webs"
next=$(mktemp -d "$releases/release.XXXXXXXX")
chmod 0755 "$next"
slot=
abandon() {
  if [[ -n $slot ]]; then systemctl disable --now "lazuli-web@$slot.service" || true; fi
  rm -rf "$next"
  echo "Activation failed before the switch. The previous release is still serving." >&2
}
trap abandon ERR
tar --extract --no-same-owner --file=- --directory="$next"
if [[ $2 == rollback ]]; then
  digest=$(base64 -d <<<"$1" | jq -er .image)
  jq -e --arg image "$digest" '.image == $image' "$previous/config.json" >/dev/null
  jq '.enableWorker = false' "$previous/config.json" >"$next/config.json"
else
  base64 -d <<<"$1" >"$next/config.json"
fi
(cd "$next" && python3 -B prepare.py image >/dev/null)
next_image=$(jq -er .image "$next/config.json")
domain=$(jq -er .domain "$next/config.json")
worker=$(jq -r '.enableWorker == true' "$next/config.json")
has_web=$(jq -r '.environment != "staging"' "$next/config.json")
old=
if [[ -L $current ]]; then old=$(readlink -e "$current"); else test ! -e "$current"; fi

link_release() {
  ln -sfn "$1" "$2.new"
  mv -Tf "$2.new" "$2"
}
# The current worker may still need credentials while it drains.
draining=$worker
if systemctl is-active --quiet lazuli.service; then draining=true; fi
bash "$next/bootstrap.sh" "$draining"

# The front proxy reads this file on every request. It is the only record of who gets the traffic.
send_traffic_to() {
  printf '172.30.0.%s' "$1" >"$direct/upstream.new"
  mv -f "$direct/upstream.new" "$direct/upstream"
}
answers() {
  curl --fail --silent --show-error --max-time 15 -H "Host: $domain" \
    "http://172.30.0.$1:8181/login" -o /dev/null
}
retiring=
if [[ $has_web == true ]]; then
  if [[ -d $direct ]]; then
    # Refuse if the front proxy cannot move the traffic yet: run direct/deploy.sh prod first.
    grep -qF "$direct/upstream" "$direct/prod.caddy"
    retiring=$(sed -n 's/^172\.30\.0\.\([23]\)$/\1/p' "$direct/upstream")
    test -n "$retiring"
  elif systemctl is-active --quiet lazuli-web@2.service; then
    retiring=2
  fi
  slot=$([[ $retiring == 2 ]] && echo 3 || echo 2)
  link_release "$next" "$webs/$slot"
  systemctl enable "lazuli-web@$slot.service"
  systemctl restart "lazuli-web@$slot.service"
  answers "$slot"
  if [[ -d $direct ]]; then send_traffic_to "$slot"; fi
fi

# From here the new website serves. Never restart a previous consumer automatically.
stop_failed_release() {
  systemctl disable --now lazuli.service || true
  echo "The website may already be the new one, but the activation did not finish and the worker is off. Verify VM shutdown and worker disconnection before recovery." >&2
}
trap stop_failed_release ERR
# First of all, so that a rollback finds the old release even if something below fails.
if [[ -n $old ]]; then
  old_image=$(jq -er .image "$old/config.json")
  if [[ -f $old/activated && $old_image != "$next_image" ]]; then
    link_release "$old" "$previous"
  fi
fi
if [[ -n $retiring ]]; then
  # An answer from the assistant takes up to two minutes. Idle connections close in ten seconds.
  for ((i = 0; i < 75; i++)); do
    if [[ -z $(ss -Htn state established "dst 172.30.0.$retiring:8181") ]]; then break; fi
    sleep 2
  done
  systemctl disable --now "lazuli-web@$retiring.service"
fi

if [[ -f /etc/systemd/system/lazuli.service ]]; then
  systemctl disable --now lazuli.service
fi
link_release "$next" "$current"
install -m 0644 "$next/lazuli.service" /etc/systemd/system/lazuli.service
systemctl daemon-reload
if [[ $worker == true ]]; then
  systemctl enable lazuli.service
  systemctl restart lazuli.service
  docker exec lazuli-worker-1 test -f /tmp/lazuli-worker-ready
fi
bash "$next/broker.sh" "$worker"
touch "$next/activated"
trap - ERR
