import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, URL } from "node:url";

const image = "registry/lazuli@sha256:abc";
const script = fileURLToPath(new URL("../../infra/deploy/gcp/run-script.mjs", import.meta.url));

function run(context, args, { lines = [], succeeded = true, webImage = image } = {}) {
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
  });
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
  "run execute") echo staging-migrate-x1 ;;
  "run executions") /bin/cat ${status} ;;
  *) /bin/cat ${entries} ;;
esac`,
  );
  const result = spawnSync(process.execPath, [script, ...args], {
    env: { PATH: bin, LAZULI_JOB_POLL_MS: "1" },
    encoding: "utf8",
  });
  return {
    code: result.status,
    output: result.stdout.trim(),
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
