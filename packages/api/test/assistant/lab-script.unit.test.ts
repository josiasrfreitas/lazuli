import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
void it("checks the local workspace before loading the database and excludes the CLI from deployment", () => {
  const script = readFileSync(new URL("../../scripts/assistant-lab.ts", import.meta.url), "utf8");
  const ignored = readFileSync(new URL("../../../../.dockerignore", import.meta.url), "utf8");
  assert.match(script, /await requireLabWorkspace\(\)[\s\S]*?await main\(db\)/);
  assert.match(ignored, /^packages\/api\/scripts\/assistant-lab\.ts$/mu);
});
