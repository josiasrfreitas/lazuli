#!/usr/bin/env bash
# Exercise the release links with a temporary filesystem and no network or services.
set -euo pipefail
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
script=$(dirname "$0")/activate-vm.sh
mkdir "$root/runtime"
touch "$root/host-ready" "$root/runtime/bootstrap.sh" "$root/runtime/prepare.py"
tar -cf "$root/runtime.tar" -C "$root/runtime" bootstrap.sh prepare.py
sed -e 's|/var/lib/lazuli/host-ready|"$root/host-ready"|' \
    -e 's|/opt/lazuli|"$root"/lazuli|g' \
    -e 's|/etc/systemd/system/lazuli.service|"$root/service"|' \
    "$script" >"$root/activate"
curl() { return 0; }
systemctl() { return 1; }
if [[ $(uname) == Darwin ]]; then
  readlink() { command readlink "$2"; }
  mv() { python3 -c 'import os,sys; os.replace(*sys.argv[1:])' "$2" "$3"; }
fi
activate() {
  local payload
  payload=$(printf '{"domain":"test.invalid","image":"%s","enableWorker":%s}' "$1" "$2" | base64)
  (source "$root/activate" "$payload" "$3") <"$root/runtime.tar"
}
activate A true deploy
activate B false deploy
activate B true deploy
jq -e '.image == "B" and .enableWorker' "$root/lazuli/config.json"
jq -e '.image == "A"' "$root/lazuli-releases/previous/config.json"
activate A false rollback
jq -e '.image == "A" and (.enableWorker == false)' "$root/lazuli/config.json"
jq -e '.image == "B"' "$root/lazuli-releases/previous/config.json"
