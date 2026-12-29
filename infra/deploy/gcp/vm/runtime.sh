#!/bin/bash
# runtime.sh start|stop worker|web [HOST] : one process, run by its systemd unit.
set -euo pipefail
action=$1 role=$2 host=${3:-2}
run=$RUNTIME_DIRECTORY
project=lazuli
if [[ $role == web ]]; then project=lazuli-web-$host; fi

compose() {
  docker compose -p "$project" --profile worker --env-file "$run/compose.env" "$@"
}

if [[ $action == stop ]]; then
  if [[ -f $run/compose.env ]]; then
    compose down --remove-orphans
  fi
  if [[ $role == worker && ${SERVICE_RESULT:-success} != success ]]; then
    python3 -B alerts.py unavailable
  fi
  exit
fi

# Reinstall before any container runs, including after host/Docker restarts.
restrict() {
  iptables -w -C "$@" 2>/dev/null || iptables -w -I "$@"
}
# Two units may start together, and the order of the rules matters.
exec 9>/run/lazuli-firewall.lock
flock 9
for index in 0 1; do
  bridge=lazuli$index
  # GCE also serves DNS on the link-local resolver.
  restrict DOCKER-USER -i "$bridge" -d 169.254.0.0/16 -j DROP
  for protocol in udp tcp; do
    restrict DOCKER-USER -i "$bridge" -d 169.254.169.254 -p "$protocol" --dport 53 -j ACCEPT
  done
  restrict INPUT -i "$bridge" -j DROP
  if [[ $index == 0 ]]; then
    restrict INPUT -i "$bridge" -s 172.30.0.3 -d 172.30.0.1 -p tcp --dport 8102 -j ACCEPT
  fi
  restrict INPUT -i "$bridge" -s "172.30.$index.2" -d 172.30.0.1 -p tcp --dport 8102 -j ACCEPT
  restrict INPUT -i "$bridge" -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
done

exec 9>&-

if [[ $role == web ]]; then
  python3 -B prepare.py web "$host"
else
  python3 -B prepare.py worker
fi
timeout=150
if jq -e '.environment == "staging"' config.json >/dev/null; then timeout=240; fi
compose up -d --wait --wait-timeout "$timeout" --remove-orphans "$role"
systemd-notify --ready
# Docker must never start a container before the host reinstalls its firewall.
# Let systemd recreate the process if it exits.
container=$(compose ps -a -q "$role")
if [[ $role == worker ]]; then
  docker logs --follow "$container" 2>&1 | python3 -B alerts.py &
fi
docker wait "$container"
exit 1
