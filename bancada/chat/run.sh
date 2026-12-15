#!/usr/bin/env bash
set -eu
exec env NODE_ENV=test node --env-file=.env --disable-warning=ExperimentalWarning --disable-warning=DeprecationWarning --import tsx bancada/chat/cli.ts "$@"
