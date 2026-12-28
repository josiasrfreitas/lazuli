import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { verifyPair } from "./deploy-vm.mjs";

async function check() {
  const [environment, ...extra] = process.argv.slice(2);
  if (!["staging", "prod"].includes(environment) || extra.length)
    throw new Error("Usage: check-release.mjs <staging|prod>");
  const stack = JSON.parse(
    execFileSync("pulumi", ["-C", "infra/gcp", "stack", "output", "-s", environment, "--json"], {
      encoding: "utf8",
    }),
  );
  const image = stack.currentMigrationImage;
  const prefix =
    "us-central1-docker.pkg.dev/united-bebop-515312-q5/lazuli-" + environment + "/lazuli@sha256:";
  if (
    stack.environment !== environment ||
    !image?.startsWith(prefix) ||
    !/^[a-f0-9]{64}$/.test(image.slice(prefix.length)) ||
    (environment === "staging"
      ? stack.stagingWorkerVm?.active !== true ||
        stack.currentImage !== image ||
        stack.stagingWorkerVm.name !== "lazuli-staging-vm"
      : stack.productionVmName !== "lazuli-prod-vm")
  )
    throw new Error("Unexpected VM or release configuration");
  await verifyPair(stack, image);
  console.log(environment, "web and worker verified", image);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await check();
