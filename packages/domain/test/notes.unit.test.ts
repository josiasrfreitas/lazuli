import assert from "node:assert/strict";
import { test } from "node:test";
import { validNoteBody } from "../src/notes.js";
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
