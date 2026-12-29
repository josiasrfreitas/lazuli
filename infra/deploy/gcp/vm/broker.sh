#!/bin/bash
# broker.sh WORKER : (re)start the credential broker only when something it uses has changed.
set -euo pipefail
cd "$(dirname "$0")"
dir=/opt/lazuli-broker
next=$(mktemp -d /run/lazuli-broker.XXXXXX)
trap 'rm -rf "$next"' EXIT
install -m 0644 broker.py lazuli-broker.service "$next/"
jq --argjson worker "$1" '{webAccount, workerAccount, environment, enableWorker: $worker}
  | with_entries(select(.value != null))' config.json >"$next/config.json"
if ! diff -r "$next" "$dir" >/dev/null 2>&1; then
  install -d -m 0755 "$dir"
  install -m 0644 "$next"/* "$dir/"
  install -m 0644 lazuli-broker.service /etc/systemd/system/
  systemctl daemon-reload
  systemctl restart lazuli-broker.service
fi
systemctl is-active --quiet lazuli-broker.service || systemctl restart lazuli-broker.service
