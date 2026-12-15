import assert from "node:assert/strict";
import { it } from "node:test";
import { mobileHash, readMobileHash } from "../../src/features/student-documents/mobile-target.js";

const id = "custom_09444c84-c30d-4c2f-9827-29428c489e81" as const;

void it("keeps the plain address for the whole list", () => {
  assert.equal(mobileHash("token"), "#token");
  assert.deepEqual(readMobileHash("#token"), { token: "token", target: null });
});

void it("carries a named attachment with accents and slashes", () => {
  const target = { id, title: "Laudo 1/2 médico", detail: "", extracts: false };
  assert.deepEqual(readMobileHash(mobileHash("token", target)), { token: "token", target });
});

void it("ignores a kind that is not an extra attachment and a broken address", () => {
  assert.equal(readMobileHash("#token/photo/Foto").target, null);
  assert.deepEqual(readMobileHash("#token/%E0%A4%A/x"), { token: "token", target: null });
});
