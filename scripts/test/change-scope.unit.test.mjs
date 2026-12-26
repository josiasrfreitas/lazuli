import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { affectsApplication } from "../ci/change-scope.mjs";

describe("affectsApplication", () => {
  const cases = [
    { files: ["infra/deploy/host.sh", "infra/pulumi/compute.ts"], app: false },
    { files: ["docs/decisions/0032-x.md", "README.md", "infra/INTEGRATIONS.md"], app: false },
    { files: [".github/workflows/gcp-image-check.yml"], app: true },
    { files: [".github/workflows/infra-new.yml"], app: true },
    { files: ["infra/pulumi/compute.ts", "packages/api/src/index.ts"], app: true },
    { files: ["apps/web/README.md"], app: true },
    { files: ["packages/db/CHANGELOG.md"], app: true },
    { files: ["scripts/runtime-env.mjs"], app: true },
    { files: [".github/workflows/ci.yml"], app: true },
    { files: [".github/actions/setup/action.yml"], app: true },
    { files: ["infra/local/gcs-seed/file.txt"], app: true },
    { files: ["infra/deploy/Dockerfile"], app: true },
    { files: ["infra/deploy/gcp/start.sh"], app: true },
    { files: ["infra/migration/postgres/admin.mjs"], app: true },
    { files: ["infra/gcp/monitoring.ts", "infra/deploy/gcp/README.md"], app: false },
    { files: ["pnpm-lock.yaml"], app: true },
    { files: ["Dockerfile"], app: true },
    { files: [], app: true },
  ];
  for (const { files, app } of cases) {
    void it(`${app ? "runs" : "skips"} the application for ${JSON.stringify(files)}`, () => {
      assert.equal(affectsApplication(files), app);
    });
  }
});
