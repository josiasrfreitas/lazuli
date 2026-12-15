#!/usr/bin/env bash
set -eu
export NODE_ENV=test
export EVAL_NAME="${EVAL_NAME:-chat_eval_bancada365}"
exec flock -x /tmp/lazuli-avaliacao.lock node --disable-warning=ExperimentalWarning --disable-warning=DeprecationWarning --env-file=.env --import tsx bancada/avaliar/main.ts "$@"
