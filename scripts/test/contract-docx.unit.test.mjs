import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { it } from "node:test";

function generate(path, ...options) {
  const output = execFileSync(
    process.execPath,
    ["--import", "tsx", "scripts/preview-student-contract.ts", "EX1", "--docx", path, ...options],
    { encoding: "utf8" },
  );
  return JSON.parse(output);
}

function xml(path, pattern) {
  return execFileSync("unzip", ["-p", path, pattern], { encoding: "utf8" });
}

it("records the operation in Word properties without printing the request ID on the contract", async (context) => {
  const directory = await mkdtemp(path.join(tmpdir(), "lazuli-docx-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, "EX1.docx");
  const requestId = randomUUID();
  assert.deepEqual(generate(file, "--request-id", requestId), { RequestId: requestId });
  const properties = xml(file, "docProps/custom.xml");
  assert.ok(properties.includes(`name="RequestId"><vt:lpwstr>${requestId}</vt:lpwstr>`));
  assert.match(properties, /name="Operation"><vt:lpwstr>contract-preview-docx<\/vt:lpwstr>/u);
  assert.match(properties, /name="Producer"><vt:lpwstr>Lazuli<\/vt:lpwstr>/u);
  assert.equal(xml(file, "word/*.xml").includes(requestId), false);

  const standalone = generate(file);
  assert.match(
    standalone.RequestId,
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u,
  );
  assert.notEqual(standalone.RequestId, requestId);
  assert.equal(xml(file, "docProps/custom.xml").includes(standalone.RequestId), true);
});
