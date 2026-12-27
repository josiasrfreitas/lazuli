import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import { amd64Image, deployment, verifyRelease } from "../../infra/deploy/gcp/deploy-vm.mjs";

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

test("reject disabled VM, wrong stack, mutable image and unexpected migration", () => {
  for (const change of [
    { productionVmName: "" },
    { environment: "staging" },
    { currentMigrationImage: "other" },
  ]) {
    assert.throws(() => deployment({ ...stack, ...change }, image, undefined, ip));
  }
  for (const bad of [registry + "/lazuli:latest", image.replace("prod", "staging")]) {
    assert.throws(() => deployment(stack, bad, "--rollback", ip));
  }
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
  for (const change of [
    { reconciling: true },
    { observedGeneration: "41" },
    { scaling: { manualInstanceCount: 1 } },
    { scaling: {} },
    { template: { containers: [{ env: [{ name: "HATCHET_CLIENT_TOKEN" }] }] } },
  ]) {
    const reads = [job, execution, { ...pool, ...change }];
    await assert.rejects(
      verifyRelease(() => reads.shift(), active),
      /pool/,
    );
  }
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
