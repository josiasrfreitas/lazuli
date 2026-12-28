import * as gcp from "@pulumi/gcp";
import * as pulumi from "@pulumi/pulumi";
import { githubBuild } from "./github.ts";
import { applicationVm } from "./production-vm.ts";
import { runtime } from "./runtime.ts";

export function environmentBase(environment: string, project: string, region: string) {
  const base = new pulumi.StackReference("organization/lazuli-gcp/shared");
  const name = "lazuli-" + environment;
  const subnet = new gcp.compute.Subnetwork(
    "subnet",
    {
      name,
      region,
      network: base.requireOutput("network"),
      ipCidrRange: environment === "prod" ? "10.71.0.0/24" : "10.70.0.0/24",
      privateIpGoogleAccess: true,
    },
    { protect: true },
  );
  const db = new gcp.sql.Database(
    "database",
    { name: "lazuli_" + environment, instance: base.requireOutput("sqlInstance") },
    { protect: true },
  );
  const bucket = new gcp.storage.Bucket(
    "files",
    {
      name: name + "-files-" + project,
      location: region,
      publicAccessPrevention: "enforced",
      uniformBucketLevelAccess: true,
      forceDestroy: false,
    },
    { protect: true },
  );
  const repo = new gcp.artifactregistry.Repository(
    "images",
    {
      repositoryId: name,
      location: region,
      format: "DOCKER",
      dockerConfig: { immutableTags: true },
    },
    { protect: true },
  );
  githubBuild(environment, repo);
  const registry = region + "-docker.pkg.dev/" + project + "/" + name;
  const account = (role: string) =>
    new gcp.serviceaccount.Account(role, { accountId: name + "-" + role }, { protect: true });
  const app = account("runtime");
  const consumer = account("worker");
  const migration = account("migration");
  const permissions: pulumi.Resource[] = [
    new gcp.storage.BucketIAMMember("objects", {
      bucket: bucket.name,
      role: "roles/storage.objectUser",
      member: app.member,
    }),
    new gcp.storage.BucketIAMMember("worker-objects", {
      bucket: bucket.name,
      role: "roles/storage.objectUser",
      member: consumer.member,
    }),
    new gcp.projects.IAMMember("web-api-consumer", {
      project,
      role: "roles/serviceusage.serviceUsageConsumer",
      member: app.member,
    }),
    new gcp.projects.IAMMember("worker-api-consumer", {
      project,
      role: "roles/serviceusage.serviceUsageConsumer",
      member: consumer.member,
    }),
    new gcp.projects.IAMMember("sql-client", {
      project,
      role: "roles/cloudsql.client",
      member: migration.member,
    }),
  ];
  const secrets = new Map<string, pulumi.Output<string>>();
  for (const key of [
    "DATABASE_URL",
    "MIGRATION_URL",
    "BETTER_AUTH_SECRET",
    "HATCHET_CLIENT_TOKEN",
    "RESEND_API_KEY",
    "SENTRY_WORKER_DSN",
    "GOOGLE_MAPS_BROWSER_KEY",
    "OPENAI_API_KEY",
    "ANTHROPIC_API_KEY",
    "SERVER_CA",
  ]) {
    const secret = new gcp.secretmanager.Secret(
      key,
      {
        secretId: name + "-" + key,
        replication: { userManaged: { replicas: [{ location: region }] } },
      },
      { protect: true },
    );
    secrets.set(key, secret.secretId);
    const readers =
      key === "SERVER_CA"
        ? [app, migration, consumer]
        : key === "MIGRATION_URL"
          ? [migration]
          : key === "SENTRY_WORKER_DSN"
            ? [consumer]
            : ["GOOGLE_MAPS_BROWSER_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY"].includes(key)
              ? [app]
              : [app, consumer];
    readers.forEach((reader, i) =>
      permissions.push(
        new gcp.secretmanager.SecretIamMember(key + "-" + i, {
          secretId: secret.id,
          role: "roles/secretmanager.secretAccessor",
          member: reader.member,
        }),
      ),
    );
    if (key === "GOOGLE_MAPS_BROWSER_KEY") {
      const domain =
        environment === "prod" ? "lazuli.fisklagarto.com.br" : "staging.lazuli.fisklagarto.com.br";
      const maps = new gcp.projects.ApiKey(
        "maps-browser",
        {
          name: name + "-maps-browser",
          displayName: name + "-maps-browser",
          restrictions: {
            apiTargets: [{ service: "maps-backend.googleapis.com" }],
            browserKeyRestrictions: { allowedReferrers: [`https://${domain}/*`] },
          },
        },
        {
          additionalSecretOutputs: ["keyString"],
          provider: new gcp.Provider("maps-api", {
            project,
            billingProject: project,
            userProjectOverride: true,
          }),
        },
      );
      permissions.push(
        new gcp.secretmanager.SecretVersion("maps-browser", {
          secret: secret.id,
          secretData: pulumi.secret(maps.keyString),
        }),
      );
    }
    if (key === "SERVER_CA")
      permissions.push(
        new gcp.secretmanager.SecretVersion("server-ca", {
          secret: secret.id,
          secretData: base.requireOutput("serverCa"),
        }),
      );
  }
  const deployments = runtime({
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
  });
  return {
    ...deployments,
    vm: applicationVm({ environment, project, region, subnet, repo, app, consumer }),
    registry: repo.repositoryId.apply(() => registry),
    bucket: bucket.name,
    runtimeAccount: app.email,
    workerAccount: consumer.email,
    migrationAccount: migration.email,
  };
}
