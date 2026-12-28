#!/bin/bash
set -euo pipefail
cd /opt/lazuli

compose() {
  docker compose --env-file /run/lazuli/compose.env "$@"
}

if [[ $1 == stop ]]; then
  if [[ -f /run/lazuli/compose.env ]]; then
    compose --profile worker down --remove-orphans
  fi
  if [[ ${SERVICE_RESULT:-success} != success ]]; then
    python3 -B alerts.py unavailable
  fi
  exit
fi

# Reinstall before any container runs, including after host/Docker restarts.
restrict() {
  iptables -w -C "$@" 2>/dev/null || iptables -w -I "$@"
}
for index in 0 1; do
  bridge=lazuli$index
  # GCE also serves DNS on the link-local resolver.
  restrict DOCKER-USER -i "$bridge" -d 169.254.0.0/16 -j DROP
  for protocol in udp tcp; do
    restrict DOCKER-USER -i "$bridge" -d 169.254.169.254 -p "$protocol" --dport 53 -j ACCEPT
  done
  restrict INPUT -i "$bridge" -j DROP
  restrict INPUT -i "$bridge" -s "172.30.$index.2" -d 172.30.0.1 -p tcp --dport 8102 -j ACCEPT
  restrict INPUT -i "$bridge" -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
done

python3 -B prepare.py
if jq -e '.environment == "staging"' config.json >/dev/null; then
  compose up -d --wait --wait-timeout 240 --remove-orphans worker
else
  compose up -d --wait --wait-timeout 150 --remove-orphans
fi
systemd-notify --ready
# Docker must never start a container before the host reinstalls its firewall.
# Let systemd recreate the project if either process exits.
if grep -qx 'COMPOSE_PROFILES=worker' /run/lazuli/compose.env; then
  docker logs --follow "$(compose ps -a -q worker)" 2>&1 | python3 -B alerts.py &
fi
pids=()
containers=$(compose ps -a -q)
for container in $containers; do
  docker wait "$container" &
  pids+=("$!")
done
wait -n "${pids[@]}"
exit 1
