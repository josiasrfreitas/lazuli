import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { URL } from "node:url";

import { edge } from "../../infra/gcp/edge.ts";

const requireInfra = createRequire(new URL("../../infra/gcp/package.json", import.meta.url));
const { runtime } = requireInfra("@pulumi/pulumi");

test("keep both DNS authorizations without creating a load balancer", async () => {
  const resources = [];
  await runtime.setMocks(
    {
      call: ({ inputs }) => inputs,
      newResource({ type, name, inputs }) {
        const state = { ...inputs };
        if (type.startsWith("gcp:")) resources.push([type.split(":").at(-1), name]);
        if (type.endsWith(":DnsAuthorization"))
          state.dnsResourceRecords = [{ type: "CNAME", name: "example", data: "example" }];
        return { id: name, state };
      },
    },
    "lazuli-gcp",
    "edge",
    false,
  );
  await runtime.runInPulumiStack(async () => edge());
  await runtime.waitForRPCs();
  assert.deepEqual(resources.toSorted(), [
    ["DnsAuthorization", "prod"],
    ["DnsAuthorization", "staging"],
  ]);
});
