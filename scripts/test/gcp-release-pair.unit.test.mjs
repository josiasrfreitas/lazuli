import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyPair, verifyWeb } from "../../infra/deploy/gcp/deploy-vm.mjs";

const image = "registry/image@sha256:" + "a".repeat(64);
const platform = "registry/image@sha256:" + "b".repeat(64);
const revision = "lazuli-staging-web-00003-54w";
const path = "services/lazuli-staging-web/revisions/" + revision;
const service = {
  observedGeneration: "7",
  generation: "7",
  terminalCondition: { state: "CONDITION_SUCCEEDED" },
  latestCreatedRevision: path,
  latestReadyRevision: path,
  template: { containers: [{ image }] },
  trafficStatuses: [{ revision, percent: 100 }],
};

function check(changes = {}, running = platform) {
  return verifyWeb(image, {
    read(key) {
      if (key === "services/lazuli-staging-web") return { ...service, ...changes };
      assert.equal(key, path);
      return { containers: [{ image: running }] };
    },
    resolvePlatform(index) {
      assert.equal(index, image);
      return platform;
    },
  });
}

test("accept only the fully serving Cloud Run revision with the intended index or manifest", async () => {
  await check();
  await check({}, image);
  await assert.rejects(check({}, "other"), /revision/);
  for (const changes of [
    { reconciling: true },
    { observedGeneration: "6" },
    { latestCreatedRevision: "other" },
    { trafficStatuses: [{ revision, percent: 90 }] },
    { trafficStatuses: [{ revision: "lazuli-staging-web-other", percent: 100 }] },
    { template: { containers: [{ image: "other" }] } },
  ])
    await assert.rejects(check(changes), /converged/);
});

test("fail the release if a VM container is absent, unhealthy or running an old digest", async () => {
  const row = image + " running healthy";
  const pair = (entries) => verifyPair({ environment: "prod" }, image, () => entries.join("\n"));
  await pair([row, row]);
  for (const entries of [[row], [row, "old running healthy"], [row, image + " running unhealthy"]])
    await assert.rejects(pair(entries), /VM release mismatch/);
  await assert.rejects(
    verifyPair({ environment: "staging" }, image, () => "old running healthy"),
    /VM release mismatch/,
  );
});
