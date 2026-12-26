# The same immutable image runs web, worker and migrations.
FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS build
WORKDIR /app
# Build and runtime scripts use the dependencies installed from the frozen lockfile.
ENV PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/* \
    && npm install --global pnpm@11.6.0
COPY . .
ARG LAZULI_BUILD_ENV
ARG SENTRY_WEB_DSN
ARG SENTRY_RELEASE
ENV NEXT_PUBLIC_SENTRY_ENVIRONMENT=$LAZULI_BUILD_ENV \
    NEXT_PUBLIC_SENTRY_DSN=$SENTRY_WEB_DSN \
    NEXT_PUBLIC_SENTRY_RELEASE=$SENTRY_RELEASE \
    SENTRY_RELEASE=$SENTRY_RELEASE
# Keep the compiler native on Apple Silicon, but install target-specific
# dependencies (Next, sharp, esbuild) for the Linux amd64 runtime as well.
ARG BUILDARCH
ARG TARGETARCH
RUN --mount=type=cache,target=/root/.local/share/pnpm/store \
    if [ "$BUILDARCH" != "$TARGETARCH" ]; then \
      printf '\nsupportedArchitectures:\n  cpu: [arm64, x64]\n' >> pnpm-workspace.yaml; \
    fi && pnpm install --frozen-lockfile --ignore-scripts
RUN pnpm --filter @lazuli/db generate
# Build values are deliberately synthetic. Runtime secrets never enter build layers.
RUN --mount=type=secret,id=sentry_auth_token \
    if [ "$LAZULI_BUILD_ENV" = prod ]; then test -s /run/secrets/sentry_auth_token; fi \
    && export SENTRY_AUTH_TOKEN="$(cat /run/secrets/sentry_auth_token 2>/dev/null || true)" \
    && CI=1 GOMAXPROCS=2 GOMEMLIMIT=3GiB APP_URL=https://build.invalid BETTER_AUTH_URL=https://build.invalid \
    BETTER_AUTH_SECRET=build-only-not-a-runtime-secret-000000000000 \
    DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build \
    EMAIL_FROM=build@build.invalid \
    pnpm --filter @lazuli/web build
RUN pnpm --filter @lazuli/worker typecheck

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/* \
    && npm install --global pnpm@11.6.0
COPY --from=build --chown=node:node /app /app
# The Next.js server uses the same public DSN and release as the browser bundle.
ARG SENTRY_WEB_DSN
ARG SENTRY_RELEASE
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false \
    SENTRY_WEB_DSN=$SENTRY_WEB_DSN \
    SENTRY_RELEASE=$SENTRY_RELEASE
USER node
# Verify the unbundled SQLite child as the final runtime user.
RUN node --input-type=module <<'JS'
import { fork } from "node:child_process";
const child = fork("/app/packages/api/src/assistant/calculation/sqlite.mjs", [], {
  env: {},
  execArgv: ["--no-warnings", "--max-old-space-size=64"],
  timeout: 5000,
});
process.exitCode = 1;
child.once("message", ready => {
  if (ready !== "ready") return child.kill();
  child.once("message", result => {
    if (result.rows?.[0]?.n === 1) process.exitCode = 0;
    child.kill();
  });
  child.send({ tables: [], sql: "SELECT 1 AS n" });
});
JS
EXPOSE 3000
CMD ["pnpm", "start:remote"]

# Cloud Run Jobs reach Cloud SQL using the migration identity over private IP.
FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0 AS caddy
FROM runtime AS cloud-run
COPY --from=caddy /usr/bin/caddy /usr/bin/caddy
ADD --chmod=0555 --checksum=sha256:9fe4c977265867453b033db36e2d59953ef1562951477163dd9bf4cced1b8025 \
    https://storage.googleapis.com/cloud-sql-connectors/cloud-sql-proxy/v2.28.4/cloud-sql-proxy.linux.amd64 /usr/local/bin/cloud-sql-proxy
RUN test "$(node -p process.arch)" = x64 && cloud-sql-proxy --version \
    && pnpm --filter @lazuli/db exec prisma version
ENTRYPOINT ["/bin/sh", "infra/deploy/gcp/start.sh"]
CMD ["web"]

# Preserve the existing ARM image and command until the AWS rollback window closes.
FROM runtime AS aws
