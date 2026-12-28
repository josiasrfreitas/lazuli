// One-time operator command for a new, empty database. Never invoked by deploy.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";

const { GCP_PROJECT: project, BOOTSTRAP_IMAGE: image, SQL_CREATED_AT: created } = process.env;
const stage = process.env.LAZULI_ENV;
const database = `lazuli_${stage}`;
const region = "us-central1";
const instance = "lazuli-postgres";
const id = `lazuli-${stage}-init-${randomBytes(4).toString("hex")}`;
const email = `${id}@${project}.iam.gserviceaccount.com`;
const member = `--member=serviceAccount:${email}`;
const accessor = "--role=roles/secretmanager.secretAccessor";
const cleanup = [];
let phase = "configuration";

function check(value) {
  if (!value) throw new Error();
}

function cli(args, input) {
  const result = spawnSync("gcloud", [...args, "--project", project, "--quiet", "--format=json"], {
    input,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    env: {
      ...process.env,
      CLOUDSDK_CORE_LOG_HTTP: "false",
      CLOUDSDK_CORE_DISABLE_FILE_LOGGING: "true",
    },
  });
  if (result.status !== 0) {
    const reason = result.stderr?.match(
      /PERMISSION_DENIED|INVALID_ARGUMENT|NOT_FOUND|ALREADY_EXISTS|RESOURCE_EXHAUSTED|FAILED_PRECONDITION/,
    )?.[0];
    console.error(`gcloud ${args[0]} ${args[1]}: ${reason ?? "falha"}`);
    throw new Error();
  }
  return result.stdout.trim() ? JSON.parse(result.stdout) : undefined;
}

async function setAdminPassword(password) {
  const { token } = cli(["auth", "print-access-token"]);
  const api = `https://sqladmin.googleapis.com/v1/projects/${project}`;
  async function request(path, options = {}) {
    const response = await fetch(api + path, {
      ...options,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(30000),
    });
    check(response.ok);
    return response.json();
  }
  let op = await request(`/instances/${instance}/users?name=postgres`, {
    method: "PUT",
    body: JSON.stringify({ name: "postgres", password }),
  });
  for (let i = 0; i < 90 && op.status !== "DONE"; i++) {
    await wait(2000);
    op = await request(`/operations/${op.name}`);
  }
  check(op.status === "DONE" && !op.error);
}

async function bootstrap() {
  check(process.argv.length === 3 && process.argv[2] === `--initialize-new-${stage}`);
  check(["staging", "prod"].includes(stage) && /^[a-z][a-z0-9-]+$/.test(project ?? ""));
  // Only promote a reviewed immutable image for the initial role bootstrap.
  const registry = `${region}-docker.pkg.dev/${project}/lazuli-staging/`;
  check(
    image?.startsWith(registry) &&
      /^[a-z0-9_-]+@sha256:[0-9a-f]{64}$/.test(image.slice(registry.length)),
  );

  phase = "instance";
  const sql = cli(["sql", "instances", "describe", instance]);
  const network = sql.settings.ipConfiguration;
  check(
    sql.createTime === created &&
      Date.now() - Date.parse(created) < 86400000 &&
      sql.state === "RUNNABLE" &&
      sql.databaseVersion === "POSTGRES_16" &&
      sql.region === region &&
      network.serverCaMode === "GOOGLE_MANAGED_INTERNAL_CA" &&
      !network.ipv4Enabled &&
      network.sslMode === "ENCRYPTED_ONLY" &&
      network.privateNetwork.endsWith("/networks/lazuli-private"),
  );
  const ip = sql.ipAddresses.find((entry) => entry.type === "PRIVATE")?.ipAddress;
  check(ip);
  const dbs = cli(["sql", "databases", "list", "--instance", instance]).map((row) => row.name);
  check(
    dbs.includes(database) &&
      dbs.every((db) => ["postgres", "lazuli_staging", database].includes(db)),
  );
  const users = cli(["sql", "users", "list", "--instance", instance]);
  const expected =
    stage === "prod"
      ? ["postgres", "lazuli_staging_owner", "lazuli_staging_runtime"]
      : ["postgres"];
  check(
    users.length === expected.length &&
      expected.every((name) => users.some((row) => row.name === name)),
  );

  phase = "secrets";
  const names = {
    ADMIN_URL: id,
    SERVER_CA: `lazuli-${stage}-SERVER_CA`,
    DATABASE_URL: `lazuli-${stage}-DATABASE_URL`,
    MIGRATION_URL: `lazuli-${stage}-MIGRATION_URL`,
  };
  const versions = (name) => cli(["secrets", "versions", "list", name]);
  check(versions(names.SERVER_CA)[0]?.state === "ENABLED");
  for (const name of [names.DATABASE_URL, names.MIGRATION_URL]) check(versions(name).length === 0);
  cli(["artifacts", "docker", "images", "describe", image]);
  cli(["secrets", "create", id, "--replication-policy=user-managed", "--locations", region]);
  cleanup.push(() => cli(["secrets", "delete", id]));
  phase = "identity";
  cli(["iam", "service-accounts", "create", id]);
  cleanup.push(() => cli(["iam", "service-accounts", "delete", email]));
  await wait(10000);
  for (const name of Object.values(names)) {
    cli(["secrets", "add-iam-policy-binding", name, member, accessor]);
    cleanup.push(() => cli(["secrets", "remove-iam-policy-binding", name, member, accessor]));
  }
  phase = "credentials";
  const password = () => randomBytes(36).toString("base64url");
  const adminPassword = password();
  const mappings = ["SERVER_CA=" + names.SERVER_CA + ":latest"];
  for (const [key, user, secret] of [
    ["ADMIN_URL", "postgres", adminPassword],
    ["MIGRATION_URL", `${database}_owner`, password()],
    ["DATABASE_URL", `${database}_runtime`, password()],
  ]) {
    const url = `postgresql://${user}:${secret}@${ip}:5432/${database}?sslmode=verify-ca&sslrootcert=/etc/lazuli/server-ca.pem&uselibpqcompat=true`;
    const version = cli(["secrets", "versions", "add", names[key], "--data-file=-"], url);
    mappings.push(`${key}=${names[key]}:${version.name.split("/").at(-1)}`);
  }
  phase = "admin";
  await setAdminPassword(adminPassword);
  cleanup.push(() => setAdminPassword(password()));
  phase = "job";
  const job = ["run", "jobs"];
  cli([
    ...job,
    "create",
    id,
    "--region",
    region,
    "--image",
    image,
    "--command=node",
    "--args=infra/migration/postgres/admin.mjs",
    "--service-account",
    email,
    `--set-env-vars=LAZULI_ENV=${stage}`,
    "--set-secrets",
    mappings.join(","),
    "--network=lazuli-private",
    `--subnet=lazuli-${stage}`,
    "--vpc-egress=private-ranges-only",
    "--max-retries=0",
    "--task-timeout=180s",
  ]);
  cleanup.push(() => cli([...job, "delete", id, "--region", region]));
  phase = "execution";
  cli([...job, "execute", id, "--wait", "--region", region]);
}

try {
  await bootstrap();
  console.log(`Bootstrap de ${stage} concluído.`);
} catch {
  console.error(`Bootstrap interrompido em ${phase} (${id}).`);
  process.exitCode = 1;
} finally {
  for (const action of cleanup.reverse()) {
    try {
      await action();
    } catch {
      console.error(`Verifique a limpeza dos recursos temporários de ${id}.`);
      process.exitCode = 1;
    }
  }
}
