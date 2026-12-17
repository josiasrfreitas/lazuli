import assert from "node:assert/strict";
import { test } from "node:test";
import { allowedSubjects, validNoteBody, mayChangeNote } from "../src/notes.js";
test("subjects are closed and author rights require current access", () => {
  const all = ["GENERAL", "PEDAGOGICAL", "FINANCIAL", "PERSONAL"];
  for (const role of ["ADMIN", "SYSTEM_ADMIN"]) assert.deepEqual(allowedSubjects(role), all);
  assert.deepEqual(allowedSubjects("TEACHER"), []);
  assert.deepEqual(allowedSubjects("SECRETARY"), all.slice(0, 3));
  assert.deepEqual(allowedSubjects("COORDINATOR"), [...all.slice(0, 2), "PERSONAL"]);
  assert.equal(
    mayChangeNote({ id: "a", role: "SECRETARY" }, { authorId: "a", subject: "PERSONAL" }),
    false,
  );
});
test("only paragraph, emphasis and list nodes", () => {
  assert.ok(validNoteBody("**Oi** e *olá*\n\n- um\n- dois"));
  for (const body of [
    "<script>alert(1)</script>",
    "[x](javascript:foo)",
    "![x](url)",
    "[x][id]\n\n[id]: /",
    "<https://a.test>",
    "    code",
    "# título",
    "***",
  ])
    assert.equal(validNoteBody(body), false, body);
});
