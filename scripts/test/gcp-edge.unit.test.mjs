import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { URL } from "node:url";

import { edge } from "../../infra/gcp/edge.ts";

const requireInfra = createRequire(new URL("../../infra/gcp/package.json", import.meta.url));
const { runtime } = requireInfra("@pulumi/pulumi");
const vm = "projects/test/global/backendServices/lazuli-prod-vm";

for (const [enabled, target] of [
  [true, vm],
  [false, "prod"],
]) {
  test(`keep both Cloud Run backends and staging traffic with routeProductionVm=${enabled}`, async () => {
    const backends = [];
    const routes = {};
    await runtime.setMocks(
      {
        call: ({ inputs }) => inputs,
        newResource({ type, name, inputs }) {
          const state = { ...inputs };
          if (type === "pulumi:pulumi:StackReference") {
            const env = name.split("/").at(-1);
            state.outputs = {
              webService: "lazuli-" + env + "-web",
              productionVmBackend: env === "prod" ? vm : "",
            };
          }
          if (type.endsWith(":DnsAuthorization"))
            state.dnsResourceRecords = [{ type: "CNAME", name: "example", data: "example" }];
          if (type.endsWith(":BackendService")) backends.push(name);
          if (type.endsWith(":URLMap") && name === "web") {
            for (const path of inputs.pathMatchers) routes[path.name] = path.defaultService;
          }
          return { id: name, state };
        },
      },
      "lazuli-gcp",
      "edge",
      false,
    );
    runtime.setAllConfig({
      "gcp:project": "test",
      "lazuli-gcp:routeProductionVm": String(enabled),
      "lazuli-gcp:routes": '["prod","staging"]',
      "lazuli-gcp:certificates": '["prod","staging"]',
    });
    await runtime.runInPulumiStack(async () => edge("us-central1"));
    await runtime.waitForRPCs();
    assert.deepEqual(backends.toSorted(), ["prod", "staging"]);
    assert.deepEqual(routes, { staging: "staging", prod: target });
  });
}
