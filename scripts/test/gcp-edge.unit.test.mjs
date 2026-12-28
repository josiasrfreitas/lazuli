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
    const redirects = [];
    await runtime.setMocks(
      {
        call: ({ inputs }) => ({ ...inputs, networkInterfaces: [{ networkIp: "10.0.0.1" }] }),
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
          if (type.endsWith(":URLMap") && name === "redirect")
            redirects.push(...inputs.pathMatchers);
          return { id: name, state };
        },
      },
      "lazuli-gcp",
      "edge",
      false,
    );
    runtime.setAllConfig({
      "gcp:project": "test",
      "lazuli-gcp:prepareDirectHttps": String(enabled),
      "lazuli-gcp:routeProductionVm": String(enabled),
      "lazuli-gcp:routes": '["prod","staging"]',
      "lazuli-gcp:certificates": '["prod","staging"]',
    });
    await runtime.runInPulumiStack(async () => edge("us-central1"));
    await runtime.waitForRPCs();
    assert.deepEqual(
      backends.toSorted(),
      enabled
        ? ["lazuli-prod-acme", "lazuli-staging-acme", "prod", "staging"]
        : ["prod", "staging"],
    );
    assert.equal(redirects.length, 2);
    for (const path of redirects) {
      assert.equal(path.defaultUrlRedirect.httpsRedirect, true);
      assert.deepEqual(
        path.pathRules,
        enabled
          ? [{ paths: ["/.well-known/acme-challenge/*"], service: "lazuli-" + path.name + "-acme" }]
          : undefined,
      );
    }
    assert.deepEqual(routes, { staging: "staging", prod: target });
  });
}
