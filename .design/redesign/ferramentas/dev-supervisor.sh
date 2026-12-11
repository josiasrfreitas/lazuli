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
trap 'stop; exit 0' INT TERM
start
while sleep 30 & wait $!; do
  avail=$(awk '/MemAvailable/{print $2}' /proc/meminfo)
  now=$(date +%s)
  if [ "$avail" -lt "$MIN_AVAIL_KB" ] && [ $((now-LAST)) -gt "$COOLDOWN" ]; then
    echo "$(date -Is) restart avail_kb=$avail" >>"$LOG"; stop; start
  fi
done
