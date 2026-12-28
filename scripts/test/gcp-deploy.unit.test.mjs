import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, URL } from "node:url";

const registry = "us-central1-docker.pkg.dev/test-project/lazuli-staging";
const image = `${registry}/lazuli@sha256:${"a".repeat(64)}`;

function deploy(context, options = {}) {
  const bin = mkdtempSync(path.join(tmpdir(), "lazuli-release-"));
  context.after(() => rmSync(bin, { recursive: true, force: true }));
  const log = path.join(bin, "actions");
  writeFileSync(log, "");
  const environment = options.vm ? "prod" : "staging";
  const outputs = {
    project: "test-project",
    region: "us-central1",
    environment,
    registry: registry.replace("staging", environment),
    productionVmName: options.vm ? "lazuli-prod-vm" : "",
    migrationJob: "staging-migrate",
    stagingWorkerVm: options.noWorkerMode ? undefined : { active: false },
  };
  writeFileSync(
    path.join(bin, "pulumi"),
    `#!/bin/sh
if [ "$1" = stack ]; then echo '${JSON.stringify(outputs)}'; else echo "$*" >> "$LOG"; fi
`,
    { mode: 0o700 },
  );
  writeFileSync(
    path.join(bin, "gcloud"),
    `#!/bin/sh
echo "$*" >> "$LOG"
case "$3" in
  describe) echo "$DEPLOYED" ;;
  execute) exit "$RESULT" ;;
  *) exit 2 ;;
esac
`,
    { mode: 0o700 },
  );
  const script = fileURLToPath(new URL("../../infra/deploy/gcp/deploy.mjs", import.meta.url));
  const result = spawnSync(
    process.execPath,
    [script, environment, options.image ?? image, ...(options.flags ?? [])],
    {
      env: {
        PATH: bin,
        LOG: log,
        DEPLOYED: options.deployed ?? image,
        RESULT: options.result ?? "0",
      },
    },
  );
  return {
    status: result.status,
    actions: readFileSync(log, "utf8").trim().split("\n").filter(Boolean),
  };
}

test("reject mutable and cross-environment references before changing infrastructure", (context) => {
  const rejected = { status: 1, actions: [] };
  assert.deepEqual(deploy(context, { noWorkerMode: true }), rejected);
  assert.deepEqual(deploy(context, { image: registry + "/lazuli:latest" }), rejected);
  assert.deepEqual(deploy(context, { image: image.replace("staging", "prod") }), rejected);
});

test("withhold rollout if the job digest differs or the migration fails", (context) => {
  const mismatch = deploy(context, { deployed: "other" });
  assert.equal(mismatch.status, 1);
  assert.equal(mismatch.actions.length, 2);
  const failed = deploy(context, { result: "1" });
  assert.equal(failed.status, 1);
  assert.equal(failed.actions.length, 3);
  assert.match(failed.actions[0], /--target .*job:Job::migrate/);
  assert.match(failed.actions[2], /jobs execute .*--wait/);
});

test("roll out the verified digest only after migration", (context) => {
  const { status, actions } = deploy(context);
  assert.equal(status, 0);
  assert.equal(actions.length, 4);
  assert.match(actions[2], /jobs execute .*--wait/);
  assert.ok(actions[3].endsWith("--config image=" + image));
});

test("production VM blocks a full Cloud Run release but allows only the migration", (context) => {
  const prod = image.replace("staging", "prod");
  const options = { image: prod, deployed: prod, vm: true };
  assert.deepEqual(deploy(context, options), { status: 1, actions: [] });
  const result = deploy(context, { ...options, flags: ["--migration-only"] });
  assert.equal(result.status, 0);
  assert.equal(result.actions.length, 3);
  assert.match(result.actions[0], /--target .*job:Job::migrate/);
  assert.match(result.actions[2], /jobs execute .*--wait/);
});
