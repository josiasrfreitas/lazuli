#!/bin/bash
# Um único dev server da worktree. Reinicia só se a memória disponível da máquina cair abaixo de
# MIN_AVAIL_KB, com intervalo mínimo de COOLDOWN segundos entre reinícios.
cd "$(dirname "$0")/../../.."
MIN_AVAIL_KB=${MIN_AVAIL_KB:-2500000}
COOLDOWN=${COOLDOWN:-300}
LOG=${DEV_LOG:-/tmp/lazuli-redesign-dev.log}
start(){ setsid pnpm dev >>"$LOG" 2>&1 & PGID=$!; LAST=$(date +%s); echo "$(date -Is) start pgid=$PGID" >>"$LOG"; }
# O next-server sai do grupo de processos do pnpm; sem matá-lo pelo cwd, o novo servidor
# falha com a porta ocupada e o development.mjs desregistra a rota do proxy ao sair.
kill_next(){ for p in $(pgrep -x next-server 2>/dev/null; pgrep -f "^next-server" 2>/dev/null); do
  [ "$(readlink /proc/$p/cwd 2>/dev/null)" = "$PWD/apps/web" ] && kill "$1" "$p" 2>/dev/null; done; }
stop(){ kill -INT -- -"$PGID" 2>/dev/null; sleep 6; kill -- -"$PGID" 2>/dev/null; kill_next -TERM; sleep 3; kill_next -KILL; sleep 1; }
# Outra worktree, ao registrar ou tirar a rota dela, pode regravar o Caddy sem a nossa: o servidor
# segue de pé na porta, mas o endereço da worktree responde 404. Repõe só a rota desta worktree,
# e só enquanto o processo dono do registro estiver vivo.
repair_route(){ python3 - "$PWD" "$(git rev-parse --path-format=absolute --git-common-dir)" <<'PY' >>"$LOG" 2>&1
import datetime, glob, json, os, sys, urllib.request
root, state = sys.argv[1], sys.argv[2]
admin = "http://127.0.0.1:" + os.environ.get("LAZULI_CADDY_ADMIN_PORT", "2019")
def call(path, method="GET", body=None):
    request = urllib.request.Request(admin + path, method=method, headers={"origin": admin, "content-type": "application/json"}, data=None if body is None else json.dumps(body).encode())
    with urllib.request.urlopen(request, timeout=2) as response:
        return json.loads(response.read() or "null")
for file in glob.glob(os.path.join(state, "lazuli-proxy-leases", "*.json")):
    lease = json.load(open(file))
    if lease.get("technicalPath") != root or lease.get("service") != "web": continue
    if not os.path.exists(f"/proc/{lease['process']['pid']}"): continue
    for name, server in (call("/config/apps/http/servers/") or {}).items():
        routes = server.get("routes", [])
        if not any(route.get("@id") == "lazuli-storybook-proxy-v1-marker" for route in routes): continue
        if any(lease["hostname"] in (match.get("host") or []) for route in routes for match in route.get("match", [])): continue
        route = {"match": [{"host": [lease["hostname"]]}], "handle": [{"handler": "reverse_proxy", "upstreams": [{"dial": f"127.0.0.1:{lease['port']}"}]}]}
        call(f"/config/apps/http/servers/{name}/routes/1", "PUT", route)
        print(datetime.datetime.now().astimezone().isoformat(timespec="seconds"), "rota reposta no proxy:", lease["hostname"])
PY
}
trap 'stop; exit 0' INT TERM
start
while sleep 30 & wait $!; do
  repair_route
  avail=$(awk '/MemAvailable/{print $2}' /proc/meminfo)
  now=$(date +%s)
  if [ "$avail" -lt "$MIN_AVAIL_KB" ] && [ $((now-LAST)) -gt "$COOLDOWN" ]; then
    echo "$(date -Is) restart avail_kb=$avail" >>"$LOG"; stop; start
  fi
done
