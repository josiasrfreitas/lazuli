// Runs a data script of the release in the migration job and brings its answer back:
//   node infra/deploy/gcp/run-script.mjs <staging|prod> <script> [options of the script]
// Exit codes are the script's: 0 PASS, 3 REVIEW, 1 failure or no answer.
import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { onVm, SCRIPTS, verifyWithCloud } from "./deploy-vm.mjs";

const POLL_MS = Number(process.env.LAZULI_JOB_POLL_MS ?? 5000);
const LOG_ATTEMPTS = 12;
const NEEDS_REVIEW = 3;
const [environment, script, ...options] = process.argv.slice(2);
if (
  !["staging", "prod"].includes(environment) ||
  !SCRIPTS.includes(script) ||
  options.some((option) => !/^[a-z0-9-]+$/iu.test(option))
)
  throw new Error(`Usage: run-script.mjs <staging|prod> <${SCRIPTS.join("|")}> [options]`);

const run = (command, args, settings = {}) =>
  execFileSync(command, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...settings });
const stack = JSON.parse(
  run("pulumi", ["stack", "output", "--json", "--stack", environment, "--non-interactive"], {
    cwd: fileURLToPath(new URL("../../gcp/", import.meta.url)),
  }),
);
const { project, region, migrationJob, currentImage, currentMigrationImage } = stack;

/** The image that activate-vm.sh finished putting on the air. */
function imageOnVm() {
  if (!stack.productionVmName || !stack.productionVmZone)
    throw new Error("Refused: this stack has no production VM to compare with. Nothing was run.");
  let image;
  try {
    const config = onVm(
      stack,
      "sudo -n sh -c 'test -f /opt/lazuli/activated && cat /opt/lazuli/config.json'",
      { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
    );
    ({ image } = JSON.parse(config));
  } catch {
    // The message of the failure could carry what the command printed.
  }
  if (!image)
    throw new Error(
      "Refused: could not read which release is active on the VM, or its last activation did not finish. Check the IAP access and /opt/lazuli. Nothing was run.",
    );
  return image;
}

// The web must already be on the release whose scripts are about to run. Production is on the VM,
// which the Pulumi outputs say nothing about.
const webImage = environment === "prod" ? imageOnVm() : currentImage;
if (!migrationJob || !webImage || webImage !== currentMigrationImage)
  throw new Error("Finish the deploy first: the job and the web must use the same image");
if (environment === "prod") await verifyWithCloud({ image: webImage, enableWorker: false });

console.error(`Image ${currentMigrationImage}`);
const scope = ["--project", project, "--region", region];
const execution = run("gcloud", [
  "run",
  "jobs",
  "execute",
  migrationJob,
  ...scope,
  // Only for this execution; the job keeps its own arguments for the next migration.
  `--args=${["infra/deploy/gcp/start.sh", script, ...options].join(",")}`,
  "--async",
  "--format=value(metadata.name)",
]).trim();
if (!/^[a-z0-9-]+$/u.test(execution)) throw new Error("The job did not start");
console.error(`Execution ${execution}`);

async function finished() {
  for (;;) {
    const { status } = JSON.parse(
      run("gcloud", [
        "run",
        "jobs",
        "executions",
        "describe",
        execution,
        ...scope,
        "--format=json",
      ]),
    );
    if (status?.completionTime) return (status.succeededCount ?? 0) === 1;
    await delay(POLL_MS);
  }
}

const readLines = () =>
  JSON.parse(
    run("gcloud", [
      "logging",
      "read",
      `resource.type="cloud_run_job" AND resource.labels.job_name="${migrationJob}" AND labels."run.googleapis.com/execution_name"="${execution}"`,
      "--project",
      project,
      "--order=asc",
      "--format=json",
    ]),
  ).flatMap(({ textPayload }) => textPayload ?? []);

const succeeded = await finished();
let lines = [];
let answer;
// Logs arrive a little after the end.
for (let attempt = 0; attempt < LOG_ATTEMPTS && !answer; attempt += 1) {
  if (attempt > 0) await delay(POLL_MS);
  lines = readLines();
  answer = lines.find((line) => /^(?:PASS|REVIEW|Failed|Linking failed|Cloud SQL)/u.test(line));
}
for (const line of lines) console.log(line);
if (succeeded && answer?.startsWith("PASS")) process.exitCode = 0;
else if (succeeded && answer?.startsWith("REVIEW")) process.exitCode = NEEDS_REVIEW;
else {
  console.error(`No PASS or REVIEW from ${execution}; look at it before running again.`);
  process.exitCode = 1;
}
