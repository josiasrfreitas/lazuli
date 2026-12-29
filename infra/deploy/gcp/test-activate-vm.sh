#!/usr/bin/env bash
# Exercise the exchange of releases with a temporary filesystem and no network or services.
set -euo pipefail
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
script=$(dirname "$0")/activate-vm.sh
mkdir "$root/runtime" "$root/lazuli-direct"
touch "$root/host-ready" "$root/runtime/"{bootstrap.sh,broker.sh,prepare.py,lazuli.service}
tar -cf "$root/runtime.tar" -C "$root/runtime" .
echo "$root/lazuli-direct/upstream" >"$root/lazuli-direct/prod.caddy"
printf 172.30.0.2 >"$root/lazuli-direct/upstream"
sed -e 's|/var/lib/lazuli/host-ready|"$root/host-ready"|' \
    -e 's|/opt/lazuli|"$root"/lazuli|g' \
    -e 's|/etc/systemd/system/lazuli.service|"$root/service"|' \
    "$script" >"$root/activate"
log() { echo "$* [traffic $(cat "$root/lazuli-direct/upstream")]" >>"$root/log"; }
curl() { [[ ! -f $root/broken ]]; }
docker() { return 0; }
ss() { return 0; }
systemctl() {
  if [[ $1 == is-active ]]; then return 1; fi
  if [[ -f $root/stuck && $* == "disable --now lazuli-web@"* ]]; then return 1; fi
  if [[ $1 != daemon-reload && $1 != enable ]]; then log "$@"; fi
}
if [[ $(uname) == Darwin ]]; then
  readlink() { command readlink "$2"; }
  mv() { python3 -c 'import os,sys; os.replace(*sys.argv[1:])' "$2" "$3"; }
fi
export root
export -f log curl docker ss systemctl
if [[ $(uname) == Darwin ]]; then export -f readlink mv; fi
activate() {
  local payload
  payload=$(printf '{"domain":"test.invalid","image":"%s","enableWorker":%s}' "$1" "$2" | base64)
  : >"$root/log"
  bash "$root/activate" "$payload" "$3" <"$root/runtime.tar"
}
expect() { diff "$root/log" - && test "$(cat "$root/lazuli-direct/upstream")" = "172.30.0.$1"; }

activate A true deploy
# The new website starts with the traffic still in the old one, which stops only after the move.
expect 3 <<'LOG'
restart lazuli-web@3.service [traffic 172.30.0.2]
disable --now lazuli-web@2.service [traffic 172.30.0.3]
restart lazuli.service [traffic 172.30.0.3]
LOG
activate B false deploy
activate B true deploy
jq -e '.image == "B" and .enableWorker' "$root/lazuli/config.json"
jq -e '.image == "A"' "$root/lazuli-releases/previous/config.json"

touch "$root/broken"
if activate C true deploy; then exit 1; fi
rm "$root/broken"
expect 3 <<'LOG'
restart lazuli-web@2.service [traffic 172.30.0.3]
disable --now lazuli-web@2.service [traffic 172.30.0.3]
LOG
jq -e '.image == "B"' "$root/lazuli/config.json"

# The old website refuses to stop after the move. The rollback still finds it.
touch "$root/stuck"
if activate C true deploy; then exit 1; fi
rm "$root/stuck"
jq -e '.image == "B"' "$root/lazuli-releases/previous/config.json"
activate B true deploy
activate A true deploy
activate B true deploy

activate A false rollback
jq -e '.image == "A" and (.enableWorker == false)' "$root/lazuli/config.json"
jq -e '.image == "B"' "$root/lazuli-releases/previous/config.json"

echo 'reverse_proxy 127.0.0.1:8181' >"$root/lazuli-direct/prod.caddy"
if activate C true deploy; then exit 1; fi
expect 2 </dev/null
