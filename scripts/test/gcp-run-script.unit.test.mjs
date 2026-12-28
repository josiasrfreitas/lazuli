import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL, URL } from "node:url";

const image = "registry/lazuli@sha256:abc";
const script = fileURLToPath(new URL("../../infra/deploy/gcp/run-script.mjs", import.meta.url));

const migration = {
  name: "jobs/lazuli-prod-migrate/executions/lazuli-prod-migrate-a",
  createTime: "2026-12-27T00:00:00Z",
  completionTime: "2026-12-27T00:01:00Z",
  succeededCount: 1,
  template: { containers: [{ image, args: ["infra/deploy/gcp/start.sh", "migrate"] }] },
};

/** `vm` is what the VM answers; without it, the VM cannot be read. */
function run(context, args, options = {}) {
  const { lines = [], succeeded = true, webImage = image, vm, ...rest } = options;
  const { last = migration, older = [] } = rest;
  const bin = mkdtempSync(path.join(tmpdir(), "lazuli-script-"));
  context.after(() => rmSync(bin, { recursive: true, force: true }));
  const log = path.join(bin, "actions");
  writeFileSync(log, "");
  const file = (name, value) => {
    writeFileSync(path.join(bin, name), JSON.stringify(value));
    return path.join(bin, name);
  };
  const outputs = file("outputs", {
    project: "test-project",
    region: "us-central1",
    migrationJob: "staging-migrate",
    currentImage: webImage,
    currentMigrationImage: image,
    productionVmName: "lazuli-prod-vm",
    productionVmZone: "us-central1-a",
    ...rest.stack,
  });
  // No network: the two answers of Cloud Run that the check reads.
  const cloud = path.join(bin, "cloud.mjs");
  const job = {
    latestCreatedExecution: { name: last.name },
    template: { template: { containers: [{ image }] } },
  };
  writeFileSync(
    cloud,
    `const pages = ${JSON.stringify([[last], older])};
globalThis.fetch = async (url) => Response.json(!String(url).includes("/executions?")
  ? ${JSON.stringify(job)}
  : String(url).includes("pageToken=2") ? { executions: pages[1] } : { executions: pages[0], nextPageToken: "2" });`,
  );
  const status = file("status", {
    status: { completionTime: "2026-12-27T00:00:00Z", ...(succeeded && { succeededCount: 1 }) },
  });
  const entries = file(
    "entries",
    lines.map((textPayload) => ({ textPayload })),
  );
  const command = (name, body) =>
    writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o700 });
  command("pulumi", `/bin/cat ${outputs}`);
  command(
    "gcloud",
    `echo "$*" >> ${log}
case "$1 $3" in
  "auth ") echo token ;;
  "compute lazuli-prod-vm") ${vm === undefined ? "exit 255" : `echo '${vm}'`} ;;
  "run execute") echo staging-migrate-x1 ;;
  "run executions") /bin/cat ${status} ;;
  *) /bin/cat ${entries} ;;
esac`,
  );
  const result = spawnSync(process.execPath, [script, ...args], {
    env: { PATH: bin, LAZULI_JOB_POLL_MS: "1", NODE_OPTIONS: `--import=${pathToFileURL(cloud)}` },
    encoding: "utf8",
  });
  return {
    code: result.status,
    output: result.stdout.trim(),
    error: result.stderr,
    actions: readFileSync(log, "utf8").trim().split("\n").filter(Boolean),
  };
}

test("runs the script in the migration job and gives back its answer", (context) => {
  const args = ["staging", "create-registrations", "--undo", "0a-1b", "--write"];
  const review = run(context, args, { lines: ["review class 1", "REVIEW: 2 left"] });
  assert.equal(review.code, 3);
  assert.equal(review.output, "review class 1\nREVIEW: 2 left");
  assert.match(
    review.actions[0],
    /jobs execute staging-migrate .*--args=infra\/deploy\/gcp\/start\.sh,create-registrations,--undo,0a-1b,--write --async/,
  );
  assert.equal(run(context, args, { lines: ["PASS: 2 registrations"] }).code, 0);
});

test("is never a success without an answer or after a failed execution", (context) => {
  const args = ["staging", "link-adjustments"];
  assert.equal(run(context, args).code, 1);
  assert.equal(run(context, args, { lines: ["PASS: 1"], succeeded: false }).code, 1);
});

test("starts nothing before the release is out or with unexpected arguments", (context) => {
  for (const [args, options] of [
    [["staging", "link-adjustments"], { webImage: "older" }],
    [["staging", "migrate"], {}],
    [["staging", "link-adjustments", "a,b"], {}],
  ]) {
    const refused = run(context, args, options);
    assert.equal(refused.code, 1);
    assert.deepEqual(refused.actions, []);
  }
});

const production = ["prod", "create-registrations"];
const started = ({ actions }) => actions.some((line) => line.startsWith("run jobs execute"));

test("in production goes by the release active on the VM, not by the Cloud Run web", (context) => {
  const vm = JSON.stringify({ image });
  const answered = run(context, production, { vm, webImage: "older", lines: ["PASS: 1"] });
  assert.equal(answered.code, 0, answered.error);
  assert.ok(started(answered));
  assert.match(
    answered.error,
    /^Image registry\/lazuli@sha256:abc\nExecution staging-migrate-x1$/m,
  );
  const read = answered.actions.find((line) => line.startsWith("compute ssh"));
  assert.match(read, /--tunnel-through-iap .*activated && cat \/opt\/lazuli\/config\.json/);
});

test("in production refuses another release, a failed migration and a VM it cannot read", (context) => {
  const vm = JSON.stringify({ image });
  const failed = { ...migration, succeededCount: 0, failedCount: 1 };
  const running = {
    name: `${migration.name}0`,
    createTime: "2026-12-26T00:00:00Z",
    template: {
      containers: [{ image, args: ["infra/deploy/gcp/start.sh", ...production.slice(1)] }],
    },
  };
  for (const [options, message] of [
    [{ vm: JSON.stringify({ image: "older" }) }, /same image/],
    [{ vm, last: failed }, /migration did not succeed/],
    [{ vm, older: [running] }, /has not finished: lazuli-prod-migrate-a0/],
    [{}, /could not read which release is active on the VM/],
    [{ vm: "not json" }, /could not read which release is active on the VM/],
    [{ vm, stack: { productionVmName: "" } }, /no production VM/],
  ]) {
    const refused = run(context, production, options);
    assert.equal(refused.code, 1);
    assert.match(refused.error, message);
    assert.ok(!started(refused));
  }
});
