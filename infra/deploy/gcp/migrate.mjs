import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

// The same job, identity and database owner also run the data scripts of a release.
const SCRIPTS = new Map([
  ["migrate", "infra/deploy/migrate.mjs"],
  ["link-adjustments", "infra/deploy/link-adjustments.mjs"],
  ["create-registrations", "infra/deploy/create-registrations.mjs"],
]);
// Their "REVIEW" is a finished run with cases left for a person. As a failed execution it would
// raise the migration alert; run-script.mjs reads the word in the log and gives back this code.
const NEEDS_REVIEW = 3;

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
  const [command = "migrate", ...options] = process.argv.slice(2);
  const script = SCRIPTS.get(command);
  if (!script) throw new Error();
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
        const result = spawnSync(process.execPath, [script, ...options], {
          env: { ...process.env, DATABASE_URL: databaseUrl },
          stdio: "inherit",
        });
        if (command !== "migrate" && result.status === NEEDS_REVIEW) return 0;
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
