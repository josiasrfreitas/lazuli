import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import {
  amd64Image,
  deployment,
  stagingWorkerDeployment,
  verifyRelease,
} from "../../infra/deploy/gcp/deploy-vm.mjs";

const project = "united-bebop-515312-q5";
const registry = `us-central1-docker.pkg.dev/${project}/lazuli-prod`;
const image = `${registry}/lazuli@sha256:${"a".repeat(64)}`;
const stack = {
  environment: "prod",
  project,
  registry,
  region: "us-central1",
  productionVmName: "lazuli-prod-vm",
  productionVmZone: "us-central1-a",
  appUrl: "https://lazuli.fisklagarto.com.br",
  currentMigrationImage: image,
};
const ip = "192.0.2.1";
const candidate = deployment(stack, image, undefined, ip);
const job = {
  template: { template: { containers: [{ image }] } },
  latestCreatedExecution: {
    name: "jobs/lazuli-prod-migrate/executions/lazuli-prod-migrate-abcde",
    completionStatus: "EXECUTION_SUCCEEDED",
  },
};
const execution = { template: { containers: [{ image }] } };
const pool = {
  generation: "42",
  observedGeneration: "42",
  terminalCondition: { state: "CONDITION_SUCCEEDED" },
  scaling: { manualInstanceCount: 0 },
  template: { containers: [{ env: [{ name: "LAZULI_ENV", value: "prod" }] }] },
};

const invalidTarget = /Expected enabled production VM and pinned production image/;
const prepare = (change) => deployment({ ...stack, ...change }, image, undefined, ip);
const rollback = (ref) => deployment(stack, ref, "--rollback", ip);

test("reject disabled VM, wrong stack and unexpected migration", () => {
  assert.throws(() => prepare({ productionVmName: "" }), invalidTarget);
  assert.throws(() => prepare({ environment: "staging" }), invalidTarget);
  assert.throws(
    () => prepare({ currentMigrationImage: "other" }),
    /Unexpected production migration digest/,
  );
});

test("rollback still requires a pinned production image", () => {
  assert.throws(() => rollback(registry + "/lazuli:latest"), invalidTarget);
  assert.throws(() => rollback(image.replace("prod", "staging")), invalidTarget);
});

test("candidate and rollback leave the consumer disabled", async () => {
  assert.equal(candidate.enableWorker, false);
  assert.equal(deployment(stack, image, "--rollback", ip).enableWorker, false);
  const reads = [job, execution];
  await verifyRelease(() => reads.shift(), candidate);
  assert.deepEqual(reads, []);
});

test("require the successful execution's actual image, not just the Job configuration", async () => {
  await assert.rejects(
    verifyRelease(() => ({}), candidate),
    /migration/,
  );
  const reads = [job, { template: { containers: [{ image: "other" }] } }];
  await assert.rejects(
    verifyRelease(
      () => reads.shift(),
      candidate,
      () => image,
    ),
    /migration/,
  );
});

test("worker activation requires a reconciled pool at zero without credentials", async () => {
  const active = deployment(stack, image, "--worker-after-drain", ip);
  assert.equal(active.enableWorker, true);
  const verifyPool = (change) => {
    const responses = [job, execution, { ...pool, ...change }];
    return verifyRelease(() => responses.shift(), active);
  };
  await assert.rejects(verifyPool({ reconciling: true }), /pool/);
  await assert.rejects(verifyPool({ observedGeneration: "41" }), /pool/);
  await assert.rejects(verifyPool({ scaling: { manualInstanceCount: 1 } }), /pool/);
  await assert.rejects(verifyPool({ scaling: {} }), /pool/);
  const template = { containers: [{ env: [{ name: "HATCHET_CLIENT_TOKEN" }] }] };
  await assert.rejects(verifyPool({ template }), /pool/);
  const reads = [job, execution, pool];
  await verifyRelease(() => reads.shift(), active);
  assert.deepEqual(reads, []);
});

test("verify the exact Linux amd64 manifest selected by the migration Job", async () => {
  const digest = "sha256:" + "b".repeat(64);
  const child = `${registry}/lazuli@${digest}`;
  const bytes = Buffer.from(
    JSON.stringify({
      manifests: [
        { digest, platform: { os: "linux", architecture: "amd64" } },
        { platform: { os: "unknown", architecture: "unknown" } },
      ],
    }),
  );
  const index = `${registry}/lazuli@sha256:${createHash("sha256").update(bytes).digest("hex")}`;
  assert.throws(() => amd64Image(image, bytes), /digest mismatch/);
  assert.equal(amd64Image(index, bytes), child);
  const reads = [
    { ...job, template: { template: { containers: [{ image: index }] } } },
    { template: { containers: [{ image: child }] } },
  ];
  await verifyRelease(
    () => reads.shift(),
    { ...candidate, image: index },
    (ref) => amd64Image(ref, bytes),
  );
});

test("staging consumer requires matching releases, an isolated host and a drained staging pool", async () => {
  const digest = image.replace("prod", "staging");
  const staging = {
    ...stack,
    environment: "staging",
    registry: registry.replace("prod", "staging"),
    stagingWorkerVm: { name: "lazuli-staging-vm", zone: "us-central1-a", active: true },
    currentImage: digest,
    currentMigrationImage: digest,
    appUrl: "https://staging.lazuli.fisklagarto.com.br",
  };
  assert.throws(() => stagingWorkerDeployment(stack, image), /staging worker VM/);
  assert.throws(
    () => stagingWorkerDeployment({ ...staging, currentMigrationImage: image }, digest),
    /matching/,
  );
  const config = stagingWorkerDeployment(staging, digest);
  assert.equal(config.enableWorker, true);
  assert.equal(config.webAccount, undefined);
  const resources = new Map([
    [
      "jobs/lazuli-staging-migrate",
      {
        latestCreatedExecution: {
          ...job.latestCreatedExecution,
          name: "lazuli-staging-migrate-abc",
        },
        template: { template: { containers: [{ image: digest }] } },
      },
    ],
    [
      "jobs/lazuli-staging-migrate/executions/lazuli-staging-migrate-abc",
      { template: { containers: [{ image: digest }] } },
    ],
    ["workerPools/lazuli-staging-worker", pool],
  ]);
  const read = (key) => resources.get(key);
  await verifyRelease(read, config);
  resources.set("workerPools/lazuli-staging-worker", {
    ...pool,
    scaling: { manualInstanceCount: 1 },
  });
  await assert.rejects(verifyRelease(read, config), /pool/);
});
