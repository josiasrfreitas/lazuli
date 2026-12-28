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
  latestCreatedExecution: { name: "jobs/lazuli-prod-migrate/executions/lazuli-prod-migrate-abcde" },
};
/** The letter of the id also says the day. */
const ran = (command, { id = "abcde", failed = false, ref = image, ...rest } = {}) => ({
  name: `jobs/lazuli-prod-migrate/executions/lazuli-prod-migrate-${id}`,
  createTime: `2026-12-${10 + id.codePointAt(0) - "a".codePointAt(0)}T00:00:00Z`,
  completionTime: "2026-12-27T00:00:00Z",
  ...(failed ? { failedCount: 1 } : { succeededCount: 1 }),
  template: {
    containers: [{ image: ref, args: ["infra/deploy/gcp/start.sh", ...command.split(" ")] }],
  },
  ...rest,
});
const execution = { executions: [ran("migrate")] };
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
  const reads = [job, { executions: [ran("migrate", { ref: "other" })] }];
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
    { executions: [ran("migrate", { ref: child })] },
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
      "jobs/lazuli-staging-migrate/executions?pageSize=100",
      { executions: [ran("migrate", { ref: digest, name: "lazuli-staging-migrate-abc" })] },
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

const verifyExecutions = async (...pages) => {
  const newest = pages
    .flat()
    .toSorted((left, right) => right.createTime.localeCompare(left.createTime))[0];
  const reads = [
    { ...job, latestCreatedExecution: { name: newest.name } },
    ...pages.map((executions, index) => ({
      executions,
      ...(index < pages.length - 1 && { nextPageToken: "next page" }),
    })),
  ];
  const asked = [];
  await verifyRelease(
    (resource) => {
      asked.push(resource);
      return reads.shift();
    },
    candidate,
    () => image,
  );
  return asked;
};
const notMigrated = /Last production migration did not succeed/;
const script = "create-registrations --write";

test("a data script that failed does not undo the migration before it", async () => {
  await verifyExecutions([ran(script, { id: "b", failed: true }), ran("migrate", { id: "a" })]);
  const asked = await verifyExecutions(
    [ran("link-adjustments", { id: "c" }), ran(script, { id: "b" })],
    [ran("migrate", { id: "a" })],
  );
  assert.match(asked.at(-1), /pageToken=next%20page$/);
});

test("a data script that worked is never the proof of a migration", async () => {
  const good = ran(script, { id: "c" });
  const older = ran("migrate", { id: "a" });
  await assert.rejects(
    verifyExecutions([good, ran("migrate", { id: "b", failed: true }), older]),
    notMigrated,
  );
  await assert.rejects(verifyExecutions([good]), notMigrated);
});

const unfinished = /has not finished: lazuli-prod-migrate-/;
const running = (command, id) =>
  ran(command, { id, completionTime: undefined, succeededCount: undefined });

test("anything still running stops it, wherever it is and however old", async () => {
  const migrated = ran("migrate", { id: "c" });
  for (const command of [script, "migrate", "something-else"]) {
    const older = running(command, "a");
    await assert.rejects(verifyExecutions([running(command, "d"), migrated]), unfinished);
    await assert.rejects(verifyExecutions([migrated, older]), unfinished);
    await assert.rejects(verifyExecutions([migrated], [older]), unfinished);
    await assert.rejects(
      verifyExecutions([migrated], [ran(script, { id: "b" })], [older]),
      unfinished,
    );
  }
});

test("the last migration is the one of the latest date, in any order", async () => {
  const good = ran("migrate", { id: "a" });
  const bad = ran("migrate", { id: "b", failed: true });
  const fixed = ran("migrate", { id: "c" });
  await assert.rejects(verifyExecutions([good, bad]), notMigrated);
  await assert.rejects(verifyExecutions([good], [bad]), notMigrated);
  await verifyExecutions([bad, good], [fixed]);
  await assert.rejects(verifyExecutions([good, { ...bad, createTime: "" }]), notMigrated);
  await assert.rejects(
    verifyExecutions([good, { ...bad, createTime: good.createTime }]),
    notMigrated,
  );
});

test("a list without an end is refused instead of cut short", async () => {
  let asked = 0;
  const endless = (resource) => {
    if (!resource.includes("?")) return job;
    asked += 1;
    return { executions: [ran("migrate")], nextPageToken: "more" };
  };
  await assert.rejects(verifyRelease(endless, candidate), /Too many executions/);
  assert.equal(asked, 100);
});

test("anything unknown or not listed yet stops the deployment", async () => {
  const migrated = ran("migrate", { id: "a" });
  for (const newest of [
    ran("something-else", { id: "b" }),
    ran("migrate --other", { id: "b" }),
    { ...ran("migrate", { id: "b" }), template: { containers: [{ image }] } },
  ])
    await assert.rejects(verifyExecutions([newest, migrated]), notMigrated);
  const stale = [job, { executions: [ran("migrate", { id: "older" })] }];
  await assert.rejects(
    verifyRelease(() => stale.shift(), candidate),
    notMigrated,
  );
});
