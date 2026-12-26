import { createRequire } from "node:module";
import { isIPv4 } from "node:net";

const { Client } = createRequire(new URL("../../../packages/db/package.json", import.meta.url))(
  "pg",
);
let step = "configuration";

function check(value) {
  if (!value) throw new Error();
}

async function bootstrap() {
  const env = process.env;
  check(env.LAZULI_ENV === "staging" || env.LAZULI_ENV === "prod");
  const db = `lazuli_${env.LAZULI_ENV}`;
  const owner = `${db}_owner`;
  const runtime = `${db}_runtime`;
  const adminUrl = new URL(env.ADMIN_URL);
  const ownerUrl = new URL(env.MIGRATION_URL);
  const runtimeUrl = new URL(env.DATABASE_URL);
  const host = adminUrl.hostname;
  check(isIPv4(host) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host));
  check(env.SERVER_CA?.includes("BEGIN CERTIFICATE"));
  const roles = [
    [adminUrl, "postgres"],
    [ownerUrl, owner],
    [runtimeUrl, runtime],
  ];
  check(new Set(roles.map(([url]) => url.password)).size === roles.length);
  for (const [url, user] of roles) {
    check(
      url.protocol === "postgresql:" &&
        url.hostname === host &&
        url.port === "5432" &&
        url.username === user &&
        url.pathname === `/${db}` &&
        /^[\w-]{40,}$/.test(url.password),
    );
  }
  const connect = (url) =>
    new Client({
      host,
      port: 5432,
      database: db,
      user: url.username,
      password: url.password,
      connectionTimeoutMillis: 15000,
      // Per-instance Cloud SQL CA, with a private IP rather than a DNS certificate.
      ssl: { ca: env.SERVER_CA, rejectUnauthorized: true, checkServerIdentity: () => undefined },
    });
  step = "connect";
  const admin = connect(adminUrl);
  await admin.connect();
  try {
    await admin.query("BEGIN");
    step = "isolation";
    const { rows } = await admin.query(
      `SELECT 1 WHERE current_database()=$1
      AND current_setting('server_version_num')::int / 10000 = 16
      AND (SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid())
      AND NOT EXISTS (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace)
      AND NOT EXISTS (SELECT FROM pg_roles WHERE rolname IN ($2, $3))`,
      [db, owner, runtime],
    );
    check(rows.length === 1);
    step = "roles";
    for (const [url, role] of roles.slice(1)) {
      await admin.query(
        `CREATE ROLE ${role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`,
      );
      await admin.query("SELECT set_config('lazuli.credential', $1, true)", [url.password]);
      await admin.query(
        `DO $$ BEGIN EXECUTE format('ALTER ROLE ${role} PASSWORD %L',current_setting('lazuli.credential')); END $$`,
      );
    }
    step = "ownership";
    await admin.query(`GRANT ${owner} TO postgres;
      REVOKE ALL ON DATABASE ${db} FROM PUBLIC;
      ALTER DATABASE ${db} OWNER TO ${owner};
      SET LOCAL ROLE ${owner};
      REVOKE ALL ON SCHEMA public FROM PUBLIC;
      GRANT CONNECT ON DATABASE ${db} TO ${runtime};
      GRANT USAGE ON SCHEMA public TO ${runtime};
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${runtime};
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${runtime};`);
    step = "permissions";
    const result = await admin.query(
      `SELECT 1 WHERE
      has_schema_privilege($1,'public','CREATE')
      AND has_schema_privilege($2,'public','USAGE')
      AND NOT has_schema_privilege($2,'public','CREATE')
      AND NOT has_database_privilege($2,current_database(),'CREATE')
      AND NOT pg_has_role($2,$1,'MEMBER')`,
      [owner, runtime],
    );
    check(result.rowCount === 1);
    await admin.query("COMMIT");
  } finally {
    await admin.end();
  }

  step = "logins";
  for (const [url, user] of roles.slice(1)) {
    const client = connect(url);
    await client.connect();
    try {
      check((await client.query("SELECT current_user")).rows[0].current_user === user);
    } finally {
      await client.end();
    }
  }
}

try {
  await bootstrap();
  process.stdout.write("Papéis e acessos verificados.\n");
} catch {
  process.stderr.write(`Falha no bootstrap SQL durante ${step}.\n`);
  process.exitCode = 1;
}
