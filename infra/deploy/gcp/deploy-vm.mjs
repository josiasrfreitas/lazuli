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

export function stagingWorkerDeployment(stack, image) {
  const stagingRegistry = `${region}-docker.pkg.dev/${project}/lazuli-staging`;
  const prefix = stagingRegistry + "/lazuli@sha256:";
  const host = "staging.lazuli.fisklagarto.com.br";
  if (
    stack.environment !== "staging" ||
    stack.project !== project ||
    stack.region !== region ||
    stack.registry !== stagingRegistry ||
    stack.stagingWorkerVm?.name !== "lazuli-staging-vm" ||
    stack.stagingWorkerVm.active !== true ||
    stack.stagingWorkerVm.zone !== region + "-a" ||
    stack.appUrl !== "https://" + host ||
    !image?.startsWith(prefix) ||
    !/^[a-f0-9]{64}$/.test(image.slice(prefix.length)) ||
    stack.currentImage !== image ||
    stack.currentMigrationImage !== image
  )
    throw new Error("Expected staging worker VM and matching web and migration digests");
  return {
    environment: "staging",
    image,
    project,
    domain: host,
    emailFrom: stack.emailFrom,
    legacyBuckets: stack.legacyBuckets,
    optionalSecrets: stack.optionalSecrets,
    bucket: stack.bucket,
    workerAccount: stack.workerAccount,
    enableWorker: true,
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
const nameOf = ({ name }) => name?.split("/").at(-1);
const isMigration = (execution) => argsOf(execution).join(" ") === `${entrypoint} migrate`;

// run-script.mjs overrides the arguments of one execution, and the execution keeps them.
function isScript(execution) {
  const [start, script] = argsOf(execution);
  return start === entrypoint && SCRIPTS.includes(script);
}

const succeeded = ({ completionTime, succeededCount, failedCount, cancelledCount }) =>
  Boolean(completionTime) && succeededCount === 1 && !failedCount && !cancelledCount;

/** Far above what one job gathers. Past it nothing is concluded, so nothing running is missed. */
const MAX_PAGES = 100;

/** Every page: one still running may be older than any other and come anywhere. */
async function allExecutions(read, name) {
  const all = [];
  let page = "";
  for (let count = 0; count < MAX_PAGES; count += 1) {
    const { executions = [], nextPageToken } = await read(
      `jobs/${name}-migrate/executions?pageSize=100${page}`,
    );
    all.push(...executions);
    if (!nextPageToken) return all;
    page = `&pageToken=${encodeURIComponent(nextPageToken)}`;
  }
  throw new Error("Too many executions of the migration job to be sure that none is running");
}

/** The last one that is not a data script, by its date and not by its place in the list. */
async function lastMigration(read, latest, name) {
  const executions = await allExecutions(read, name);
  const running = executions.find(({ completionTime }) => !completionTime);
  if (running)
    throw new Error(`An execution of the migration job has not finished: ${nameOf(running)}`);
  // A list that does not have the newest one yet could be missing others.
  if (!latest || !executions.some((execution) => nameOf(execution) === latest)) return undefined;
  const dated = executions
    .filter((execution) => !isScript(execution))
    .map((execution) => ({ execution, at: Date.parse(execution.createTime) }));
  if (dated.some(({ at }) => Number.isNaN(at))) return undefined;
  const [last, before] = dated.toSorted((left, right) => right.at - left.at);
  return last?.at === before?.at ? undefined : last.execution;
}

export async function verifyRelease(read, config, resolvePlatform) {
  const staging = config.environment === "staging";
  const name = staging ? "lazuli-staging" : "lazuli-prod";
  const job = await read(`jobs/${name}-migrate`);
  const latest = nameOf(job.latestCreatedExecution ?? {});
  const result = await lastMigration(read, latest, name);
  if (
    !result ||
    !isMigration(result) ||
    !succeeded(result) ||
    !nameOf(result)?.startsWith(name + "-migrate-") ||
    !/^lazuli-(prod|staging)-migrate-[a-z0-9]+$/.test(nameOf(result)) ||
    job.template?.template?.containers?.[0]?.image !== config.image
  ) {
    throw new Error(
      `Last ${staging ? "staging" : "production"} migration did not succeed with this digest`,
    );
  }
  const executed = result.template?.containers?.[0]?.image;
  // Cloud Run resolves the OCI index in the Job to a platform manifest at execution.
  if (executed !== config.image && executed !== (await resolvePlatform(config.image))) {
    throw new Error("Unexpected migration execution image");
  }
  if (!config.enableWorker) return;
  const pool = await read(`workerPools/${name}-worker`);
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
    if (!response.ok) throw new Error(`Cannot verify image index (${response.status})`);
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
      stack.environment === "staging" ? stack.stagingWorkerVm.name : stack.productionVmName,
      "--zone",
      stack.environment === "staging" ? stack.stagingWorkerVm.zone : stack.productionVmZone,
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

export async function verifyWeb(image, { read, resolvePlatform }) {
  const service = "services/lazuli-staging-web";
  const web = await read(service);
  const traffic = web.trafficStatuses;
  const revision = traffic?.[0]?.revision;
  if (
    web.reconciling ||
    !web.generation ||
    web.observedGeneration !== web.generation ||
    web.terminalCondition?.state !== "CONDITION_SUCCEEDED" ||
    web.template?.containers?.[0]?.image !== image ||
    traffic?.length !== 1 ||
    traffic[0].percent !== 100 ||
    !/^lazuli-staging-web-[a-z0-9-]+$/.test(revision) ||
    web.latestCreatedRevision !== web.latestReadyRevision ||
    !web.latestReadyRevision?.endsWith("/revisions/" + revision)
  )
    throw new Error("Staging web has not converged on the requested release");
  const running = await read(service + "/revisions/" + revision);
  const actual = running.containers?.[0]?.image;
  if (!actual || (actual !== image && actual !== (await resolvePlatform(image))))
    throw new Error("Staging revision does not match the release image");
}

export async function verifyPair(stack, image, inspect = onVm) {
  const staging = stack.environment === "staging";
  const roles = staging ? ["worker"] : ["worker", "web"];
  const containers = roles.map((role) => "lazuli-" + role + "-1").join(" ");
  const command = `sudo -n docker inspect --format '{{.Config.Image}} {{.State.Status}} {{.State.Health.Status}}' ${containers}`;
  const rows = inspect(stack, command, { encoding: "utf8" }).trim().split("\n");
  if (rows.length !== roles.length || rows.some((row) => row !== image + " running healthy"))
    throw new Error(
      "VM release mismatch or unhealthy container. Check both processes before resuming dispatch.",
    );
  if (staging) await verifyWeb(image, cloud());
}

async function deploy() {
  const [image, mode, ...extra] = process.argv.slice(2);
  if (!image || extra.length) {
    throw new Error(
      "Usage: deploy-vm.mjs IMAGE [--worker-after-drain|--rollback|--staging-worker-after-drain]",
    );
  }
  const staging = mode === "--staging-worker-after-drain";
  const stack = JSON.parse(
    run("pulumi", [
      "-C",
      "infra/gcp",
      "stack",
      "output",
      "--stack",
      staging ? "staging" : "prod",
      "--json",
    ]),
  );
  const ip = staging
    ? undefined
    : run("gcloud", [
        "compute",
        "addresses",
        "describe",
        "lazuli-web",
        "--global",
        "--project",
        project,
        "--format=value(address)",
      ]);
  const config = staging
    ? stagingWorkerDeployment(stack, image)
    : deployment(stack, image, mode, ip);
  const rollback = mode === "--rollback";
  if (!rollback) await verifyWithCloud(config);
  if (staging) await verifyWeb(image, cloud());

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
  if (config.enableWorker) await verifyPair(stack, image);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await deploy();
