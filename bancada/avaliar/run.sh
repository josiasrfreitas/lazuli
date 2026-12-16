#!/usr/bin/env bash
set -eu
export NODE_ENV=test
etapa=""
piloto=0
reler=0
for arg in "$@"; do
  case "$arg" in
    --etapa=*) etapa="${arg#*=}" ;;
    --piloto) piloto=1 ;;
    --reler=*) reler=1 ;;
  esac
done
if [[ -z "$etapa" ]]; then
  for fase in relampago rapida completa; do
    bash bancada/avaliar/run.sh --etapa="$fase" "$@"
  done
  exit 0
fi
case "$etapa" in
  completa|estresse) export EVAL_NAME=chat_eval_completa365 ;;
  rapida|relampago|assistente|regressao) export EVAL_NAME="${EVAL_NAME:-chat_eval_bancada365}" ;;
  *) echo "Etapa inválida" >&2; exit 2 ;;
esac
command=(node --disable-warning=ExperimentalWarning --disable-warning=DeprecationWarning --env-file=.env --import tsx bancada/avaliar/main.ts "$@")
if ((piloto && reler)); then
  exec "${command[@]}"
fi
exec flock -x /tmp/lazuli-avaliacao.lock "${command[@]}"
