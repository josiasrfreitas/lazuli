#!/usr/bin/env bash
set -eu
export NODE_ENV=test
exec node --disable-warning=ExperimentalWarning --disable-warning=DeprecationWarning --env-file=.env --import tsx bancada/avaliar/main.ts "$@"
