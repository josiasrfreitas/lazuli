import * as gcp from "@pulumi/gcp";
import * as pulumi from "@pulumi/pulumi";

interface Inputs {
  name: string;
  environment: string;
  project: string;
  region: string;
  registry: string;
  secrets: Map<string, pulumi.Output<string>>;
  app: gcp.serviceaccount.Account;
  consumer: gcp.serviceaccount.Account;
  migration: gcp.serviceaccount.Account;
  bucket: gcp.storage.Bucket;
  subnet: gcp.compute.Subnetwork;
  db: gcp.sql.Database;
  permissions: pulumi.Resource[];
}

export function runtime({
  name,
  environment,
  project,
  region,
  registry,
  secrets,
  app,
  consumer,
  migration,
  bucket,
  subnet,
  db,
  permissions,
}: Inputs) {
  const config = new pulumi.Config();
  const image = config.get("image") ?? "";
  const migrationImage = config.get("migrationImage") ?? "";
  for (const ref of [image, migrationImage]) {
    if (
      ref &&
      (!ref.startsWith(registry + "/") ||
        !/^[a-z0-9_-]+@sha256:[0-9a-f]{64}$/.test(ref.slice(registry.length + 1)))
    )
      throw new Error("Use a digest in the environment registry.");
  }
  const workerCount = config.getNumber("workerCount") ?? 0;
  if (![0, 1].includes(workerCount)) throw new Error("workerCount must be 0 or 1.");
  const common = { location: region, deletionProtection: true };
  const connection = {
    vpcAccess: {
      egress: "PRIVATE_RANGES_ONLY",
      networkInterfaces: [
        {
          network: subnet.network.apply((url) => url.slice(url.indexOf("projects/"))),
          subnetwork: subnet.id,
        },
      ],
    },
    volumes: [
      {
        name: "ca",
        secret: {
          secret: secrets.get("SERVER_CA")!,
          items: [{ version: "latest", path: "server-ca.pem" }],
        },
      },
    ],
  };
  const container = (role: string) => ({
    image: role === "migrate" ? migrationImage : image,
    commands: ["/bin/sh"],
    args: ["infra/deploy/gcp/start.sh", role],
    resources: { limits: { cpu: "1", memory: "1Gi" } },
    volumeMounts: [{ name: "ca", mountPath: "/etc/lazuli" }],
  });
  const env = (name: string, value: pulumi.Input<string>) => ({ name, value });
  const secret = (key: string) => ({
    name: key === "MIGRATION_URL" ? "DATABASE_URL" : key,
    valueSource: { secretKeyRef: { secret: secrets.get(key)!, version: "latest" } },
  });
  const commonEnv = [env("LAZULI_ENV", environment), env("NODE_ENV", "production")];
  const job = migrationImage
    ? new gcp.cloudrunv2.Job(
        "migrate",
        {
          ...common,
          name: name + "-migrate",
          template: {
            taskCount: 1,
            parallelism: 1,
            template: {
              ...connection,
              serviceAccount: migration.email,
              maxRetries: 0,
              timeout: "1800s",
              containers: [
                {
                  ...container("migrate"),
                  envs: [
                    ...commonEnv,
                    secret("MIGRATION_URL"),
                    env(
                      "CLOUD_SQL_INSTANCE",
                      pulumi.interpolate`${project}:${region}:${db.instance}`,
                    ),
                  ],
                },
              ],
            },
          },
        },
        { dependsOn: permissions },
      )
    : undefined;
  const outputs = {
    currentImage: image,
    currentMigrationImage: migrationImage,
    migrationJob: job?.name,
  };
  if (!image) return { ...outputs, webService: undefined, workerPool: undefined };
  const appUrl = config.require("appUrl");
  if (new URL(appUrl).origin !== appUrl || !appUrl.startsWith("https://"))
    throw new Error("Use an HTTPS origin.");
  const optional = config.getObject<string[]>("optionalSecrets") ?? [];
  if (
    optional.some(
      (key) => !["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "SENTRY_WORKER_DSN"].includes(key),
    )
  )
    throw new Error("Unsupported optional secret.");
  const appEnv = [
    ...commonEnv,
    env("STORAGE_PROVIDER", "gcs"),
    env("GCS_BUCKET", bucket.name),
    env("GCS_LEGACY_BUCKETS", config.get("legacyBuckets") ?? ""),
    env("APP_URL", appUrl),
    env("BETTER_AUTH_URL", appUrl),
    env("EMAIL_FROM", config.require("emailFrom")),
    env("HATCHET_CLIENT_NAMESPACE", name),
    ...["DATABASE_URL", "BETTER_AUTH_SECRET", "HATCHET_CLIENT_TOKEN", "RESEND_API_KEY"].map(secret),
  ];
  const web = new gcp.cloudrunv2.Service(
    "web",
    {
      ...common,
      name: name + "-web",
      ingress: config.getBoolean("publicWeb")
        ? "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER"
        : "INGRESS_TRAFFIC_ALL",
      template: {
        ...connection,
        serviceAccount: app.email,
        scaling: { minInstanceCount: 0, maxInstanceCount: 2 },
        maxInstanceRequestConcurrency: 8,
        containers: [
          {
            ...container("web"),
            ports: { containerPort: 8080 },
            envs: [
              ...appEnv,
              env("GOOGLE_CLOUD_QUOTA_PROJECT", project),
              secret("GOOGLE_MAPS_BROWSER_KEY"),
              ...optional.filter((key) => key !== "SENTRY_WORKER_DSN").map(secret),
            ],
          },
        ],
      },
    },
    { dependsOn: permissions },
  );
  if (config.getBoolean("publicWeb"))
    new gcp.cloudrunv2.ServiceIamMember("public-web", {
      location: region,
      name: web.name,
      role: "roles/run.invoker",
      member: "allUsers",
    });
  const worker = new gcp.cloudrunv2.WorkerPool(
    "worker",
    {
      ...common,
      name: name + "-worker",
      scaling: { scalingMode: "MANUAL", manualInstanceCount: workerCount },
      template: {
        ...connection,
        serviceAccount: consumer.email,
        containers: [
          {
            ...container("worker"),
            envs: [
              // A disabled pool must not authenticate against the source tenant even during a rollout.
              ...appEnv.filter(({ name }) => workerCount === 1 || name !== "HATCHET_CLIENT_TOKEN"),
              env("IDENTITY_OCR_PROVIDER", "vision"),
              ...optional.filter((key) => key === "SENTRY_WORKER_DSN").map(secret),
            ],
          },
        ],
      },
    },
    { dependsOn: permissions },
  );
  return { ...outputs, webService: web.name, workerPool: worker.name };
}
