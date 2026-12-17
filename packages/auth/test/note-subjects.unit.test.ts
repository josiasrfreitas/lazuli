import assert from "node:assert/strict";
import { test } from "node:test";
import { allowedSubjects, mayChangeNote } from "../src/capabilities.js";
void test("subjects are closed and author rights require current access", () => {
  const all = ["GENERAL", "PEDAGOGICAL", "FINANCIAL", "PERSONAL"];
  for (const role of ["ADMIN", "SYSTEM_ADMIN"] as const)
    assert.deepEqual(allowedSubjects(role), all);
  assert.deepEqual(allowedSubjects("TEACHER"), []);
  assert.deepEqual(allowedSubjects("SECRETARY"), all.slice(0, 2));
  assert.deepEqual(allowedSubjects("COORDINATOR"), all.slice(0, 3));
  assert.equal(
    mayChangeNote({ id: "a", role: "SECRETARY" }, { authorId: "a", subject: "PERSONAL" }),
    false,
  );
});
