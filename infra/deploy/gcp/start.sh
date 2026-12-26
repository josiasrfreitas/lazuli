#!/bin/sh
# Run from the shared image's /app directory. Keep Node as PID 1 for SIGTERM.
set -eu

case "${1:-}" in
  migrate) exec node infra/deploy/gcp/migrate.mjs ;;
  web|worker) ;;
  *) echo 'Expected web, worker or migrate' >&2; exit 2 ;;
esac

if [ "${STORAGE_PROVIDER:-}" != gcs ]; then
  echo 'Cloud Run requires STORAGE_PROVIDER=gcs' >&2
  exit 1
fi
node scripts/runtime-check.mjs --remote
node scripts/turbo-env-check.mjs
if [ "$1" = web ]; then
  cd apps/web
  exec node node_modules/next/dist/bin/next start --hostname 0.0.0.0 --port "${PORT:-8080}"
fi

cd apps/worker
exec node --enable-source-maps --import tsx src/start.ts
