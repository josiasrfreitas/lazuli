import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("../../gcp/", import.meta.url));
const [environment, image, ...flags] = process.argv.slice(2);
const migrationOnly = flags.length === 1 && flags[0] === "--migration-only";
if (
  !["staging", "prod"].includes(environment) ||
  !image ||
  (flags.length && (!migrationOnly || environment !== "prod"))
) {
  throw new Error(
    "Usage: deploy.mjs <staging|prod> <Artifact Registry image@sha256:digest> [--migration-only]",
  );
}

const stack = ["--stack", environment, "--non-interactive"];
function outputs() {
  return JSON.parse(
    execFileSync("pulumi", ["stack", "output", "--json", ...stack], {
      cwd,
      encoding: "utf8",
    }),
  );
}

function apply(...options) {
  execFileSync("pulumi", ["up", ...stack, "--yes", "--suppress-outputs", ...options], {
    cwd,
    stdio: "inherit",
  });
}

const {
  project,
  region,
  registry,
  environment: target,
  currentImage,
  productionVmName,
  stagingWorkerVm,
} = outputs();
if (environment === "staging" && typeof stagingWorkerVm?.active !== "boolean")
  throw new Error("Missing staging consumer mode. Apply the staging infrastructure first.");
if (productionVmName && !migrationOnly) {
  throw new Error("Production VM enabled. Use --migration-only followed by deploy-vm.mjs");
}
const prefix = `${registry}/lazuli@sha256:`;
if (
  target !== environment ||
  !project ||
  !region ||
  registry !== `${region}-docker.pkg.dev/${project}/lazuli-${environment}` ||
  !image.startsWith(prefix) ||
  !/^[a-f0-9]{64}$/.test(image.slice(prefix.length))
)
  throw new Error("Expected immutable Lazuli image in this stack's repository");

const jobUrn = `urn:pulumi:${environment}::lazuli-gcp::gcp:cloudrunv2/job:Job::migrate`;
const migration = ["--config", `migrationImage=${image}`];
// Infrastructure prerequisites must already exist. Restrict this update to the
// job so no new website or consumer can start before the schema is ready.
apply(
  "--target",
  jobUrn,
  ...migration,
  ...(currentImage ? ["--config", `image=${currentImage}`] : []),
);
const { migrationJob } = outputs();
if (!migrationJob) throw new Error("Missing migration job");
const scope = ["--project", project, "--region", region];
const deployed = execFileSync(
  "gcloud",
  [
    "run",
    "jobs",
    "describe",
    migrationJob,
    ...scope,
    "--format=value(spec.template.spec.template.spec.containers[0].image)",
  ],
  { encoding: "utf8" },
).trim();
if (deployed !== image) throw new Error("Migration job image differs from the release digest");

execFileSync("gcloud", ["run", "jobs", "execute", migrationJob, ...scope, "--wait"], {
  stdio: "inherit",
});
if (!migrationOnly) apply(...migration, "--config", `image=${image}`);

// Keep the staging web on Cloud Run. The worker follows the validated web digest.
if (environment === "staging") {
  const live = outputs();
  if (live.stagingWorkerVm?.active !== stagingWorkerVm?.active)
    throw new Error(
      "Worker mode changed during staging rollout. Verify the consumer before dispatch.",
    );
  if (live.stagingWorkerVm.active)
    execFileSync(
      process.execPath,
      [
        fileURLToPath(new URL("./deploy-vm.mjs", import.meta.url)),
        image,
        "--staging-worker-after-drain",
      ],
      { stdio: "inherit" },
    );
}
