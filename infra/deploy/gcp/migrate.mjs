import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

// Prisma's schema engine and pg accept different TLS options. Keep all database
// traffic inside this job's loopback namespace until the proxy encrypts it.
function migrationUrl() {
  const environment = process.env.LAZULI_ENV;
  if (!["staging", "prod"].includes(environment)) throw new Error();
  const url = new URL(process.env.DATABASE_URL);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.username !== `lazuli_${environment}_owner` ||
    url.pathname !== `/lazuli_${environment}` ||
    !url.password
  )
    throw new Error();
  url.hostname = "127.0.0.1";
  url.port = "15432";
  url.search = "?sslmode=disable";
  return url.href;
}

async function run() {
  const instance = process.env.CLOUD_SQL_INSTANCE;
  if (!/^[a-z0-9-]+:[a-z0-9-]+:[a-z0-9-]+$/.test(instance ?? "")) throw new Error();
  const databaseUrl = migrationUrl();
  const proxy = spawn(
    "cloud-sql-proxy",
    [
      "--private-ip",
      "--address=127.0.0.1",
      "--port=15432",
      "--health-check",
      "--run-connection-test",
      "--quiet",
      instance,
    ],
    { stdio: "inherit" },
  );
  await once(proxy, "spawn");
  const stopped = once(proxy, "close");
  try {
    for (let attempt = 0; attempt < 60; attempt++) {
      if (proxy.exitCode !== null || proxy.signalCode) throw new Error();
      const response = await fetch("http://127.0.0.1:9090/readiness", {
        signal: AbortSignal.timeout(1000),
      }).catch(() => undefined);
      if (response?.ok) {
        const result = spawnSync(process.execPath, ["infra/deploy/migrate.mjs"], {
          env: { ...process.env, DATABASE_URL: databaseUrl },
          stdio: "inherit",
        });
        return result.status ?? 1;
      }
      await delay(500);
    }
    throw new Error();
  } finally {
    proxy.kill();
    await stopped;
  }
}

try {
  process.exitCode = await run();
} catch {
  console.error("Cloud SQL migration preflight failed. Connection details withheld.");
  process.exitCode = 1;
}
