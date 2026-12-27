import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { isIPv4 } from "node:net";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("../../../", import.meta.url));
const project = "united-bebop-515312-q5";
const region = "us-central1";
const registry = `${region}-docker.pkg.dev/${project}/lazuli-prod`;
const domain = "lazuli.fisklagarto.com.br";
/** What the migration job also runs, with the arguments of that execution only. */
export const SCRIPTS = ["link-adjustments", "create-registrations"];

function run(command, args) {
  return execFileSync(command, args, { cwd, encoding: "utf8" }).trim();
}

export function deployment(stack, image, mode, loadBalancerIp) {
  const prefix = `${registry}/lazuli@sha256:`;
  if (
    stack.environment !== "prod" ||
    stack.project !== project ||
    stack.region !== region ||
    stack.registry !== registry ||
    stack.productionVmName !== "lazuli-prod-vm" ||
    !/^us-central1-[a-z]$/.test(stack.productionVmZone) ||
    stack.appUrl !== `https://${domain}` ||
    !isIPv4(loadBalancerIp) ||
    !image?.startsWith(prefix) ||
    !/^[a-f0-9]{64}$/.test(image.slice(prefix.length)) ||
    ![undefined, "--worker-after-drain", "--rollback"].includes(mode)
  ) {
    throw new Error("Expected enabled production VM and pinned production image");
  }
  if (mode !== "--rollback" && stack.currentMigrationImage !== image) {
    throw new Error("Unexpected production migration digest");
  }
  return {
    image,
    project,
    domain,
    loadBalancerIp,
    emailFrom: stack.emailFrom,
    legacyBuckets: stack.legacyBuckets,
    optionalSecrets: stack.optionalSecrets,
    bucket: stack.bucket,
    webAccount: stack.runtimeAccount,
    workerAccount: stack.workerAccount,
    enableWorker: mode === "--worker-after-drain",
  };
}

export function amd64Image(image, bytes) {
  const [repository, digest] = image.split("@");
  if (digest !== "sha256:" + createHash("sha256").update(bytes).digest("hex")) {
    throw new Error("Artifact Registry index digest mismatch");
  }
  const index = JSON.parse(bytes.toString());
  const matches = index.manifests.filter(
    ({ platform }) => platform?.os === "linux" && platform.architecture === "amd64",
  );
  if (matches.length !== 1 || !/^sha256:[0-9a-f]{64}$/.test(matches[0].digest)) {
    throw new Error("Expected a single Linux amd64 manifest");
  }
  return `${repository}@${matches[0].digest}`;
}

const entrypoint = "infra/deploy/gcp/start.sh";
const argsOf = ({ template }) => template?.containers?.[0]?.args ?? [];
const isMigration = (execution) => argsOf(execution).join(" ") === `${entrypoint} migrate`;

// run-script.mjs overrides the arguments of one execution, and the execution keeps them.
function isFinishedScript(execution) {
  const [start, script] = argsOf(execution);
  return start === entrypoint && SCRIPTS.includes(script) && Boolean(execution.completionTime);
}

const succeeded = ({ completionTime, succeededCount, failedCount, cancelledCount }) =>
  Boolean(completionTime) && succeededCount === 1 && !failedCount && !cancelledCount;

/** Newest first. Whatever is not a data script that ended has to be a migration that worked. */
async function lastMigration(read, latest) {
  let page = "";
  let first = true;
  do {
    const { executions = [], nextPageToken } = await read(
      `jobs/lazuli-prod-migrate/executions?pageSize=100${page}`,
    );
    if (first && (!latest || executions[0]?.name?.split("/").at(-1) !== latest)) return undefined;
    first = false;
    const found = executions.find((execution) => !isFinishedScript(execution));
    if (found) return found;
    page = nextPageToken ? `&pageToken=${encodeURIComponent(nextPageToken)}` : "";
  } while (page);
  return undefined;
}

export async function verifyRelease(read, config, resolvePlatform) {
  const job = await read("jobs/lazuli-prod-migrate");
  const latest = job.latestCreatedExecution?.name?.split("/").at(-1);
  const result = await lastMigration(read, latest);
  if (
    !result ||
    !isMigration(result) ||
    !succeeded(result) ||
    !/^lazuli-prod-migrate-[a-z0-9]+$/.test(result.name?.split("/").at(-1)) ||
    job.template?.template?.containers?.[0]?.image !== config.image
  ) {
    throw new Error("Last production migration did not succeed with this digest");
  }
  const executed = result.template?.containers?.[0]?.image;
  // Cloud Run resolves the OCI index in the Job to a platform manifest at execution.
  if (executed !== config.image && executed !== (await resolvePlatform(config.image))) {
    throw new Error("Unexpected migration execution image");
  }
  if (!config.enableWorker) return;
  const pool = await read("workerPools/lazuli-prod-worker");
  const containers = pool.template?.containers;
  if (
    pool.reconciling ||
    !pool.generation ||
    pool.generation !== pool.observedGeneration ||
    pool.terminalCondition?.state !== "CONDITION_SUCCEEDED" ||
    pool.scaling?.manualInstanceCount !== 0 ||
    containers?.length !== 1 ||
    !Array.isArray(containers[0].env) ||
    containers[0].env.some(({ name }) => name === "HATCHET_CLIENT_TOKEN")
  ) {
    throw new Error("Cloud Run worker pool must be reconciled at zero without a Hatchet token");
  }
}

/** Reads Cloud Run and the registry with the operator's own access. */
function cloud() {
  const token = run("gcloud", ["auth", "print-access-token"]);
  const headers = { Authorization: `Bearer ${token}` };
  async function read(resource) {
    const url = `https://run.googleapis.com/v2/projects/${project}/locations/${region}/${resource}`;
    const response = await fetch(url, { headers });
    if (!response.ok) throw new Error(`Cannot verify ${resource} (${response.status})`);
    return response.json();
  }
  async function resolvePlatform(image) {
    const [host, ...path] = image.split("/");
    const [repo, digest] = path.join("/").split("@");
    const response = await fetch(`https://${host}/v2/${repo}/manifests/${digest}`, {
      headers: { ...headers, Accept: "application/vnd.oci.image.index.v1+json" },
    });
    if (!response.ok) throw new Error(`Cannot verify production index (${response.status})`);
    return amd64Image(image, Buffer.from(await response.arrayBuffer()));
  }
  return { read, resolvePlatform };
}

export async function verifyWithCloud(config) {
  const { read, resolvePlatform } = cloud();
  await verifyRelease(read, config, resolvePlatform);
}

/** Runs one command on the VM, through the same door the deployment uses. */
export function onVm(stack, command, options) {
  return execFileSync(
    "gcloud",
    [
      "compute",
      "ssh",
      stack.productionVmName,
      "--zone",
      stack.productionVmZone,
      "--project",
      project,
      "--tunnel-through-iap",
      "--ssh-flag=-T",
      "--command",
      command,
    ],
    { cwd, ...options },
  );
}

async function deploy() {
  const [image, mode, ...extra] = process.argv.slice(2);
  if (!image || extra.length) {
    throw new Error("Usage: deploy-vm.mjs IMAGE [--worker-after-drain|--rollback]");
  }
  const stack = JSON.parse(
    run("pulumi", ["-C", "infra/gcp", "stack", "output", "--stack", "prod", "--json"]),
  );
  const ip = run("gcloud", [
    "compute",
    "addresses",
    "describe",
    "lazuli-web",
    "--global",
    "--project",
    project,
    "--format=value(address)",
  ]);
  const config = deployment(stack, image, mode, ip);
  const rollback = mode === "--rollback";
  if (!rollback) await verifyWithCloud(config);

  // Pin both the remote command and runtime files to the same revision.
  const revision = run("git", ["rev-parse", "--verify", "HEAD"]);
  const archive = rollback
    ? Buffer.alloc(0)
    : execFileSync("git", ["archive", "--format=tar", `${revision}:infra/deploy/gcp/vm`], { cwd });
  const activate = execFileSync("git", ["show", `${revision}:infra/deploy/gcp/activate-vm.sh`], {
    cwd,
  }).toString("base64");
  const payload = Buffer.from(JSON.stringify(config)).toString("base64");
  const command = `sudo -n flock -n /run/lazuli-deploy.lock bash -c "$(echo ${activate} | base64 -d)" -- ${payload} ${rollback ? "rollback" : "deploy"}`;
  onVm(stack, command, { input: archive, stdio: ["pipe", "inherit", "inherit"] });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await deploy();
