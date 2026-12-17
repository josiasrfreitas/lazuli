import assert from "node:assert/strict";
import { test } from "node:test";
import { noteBodyError, validNoteBody } from "../src/notes.js";

void test("only empty, oversized and NUL-containing notes are invalid", () => {
  assert.ok(validNoteBody("x".repeat(20_000)));
  const errors = ["", "   \n", "x".repeat(20_001), "antes\0depois"];
  for (const body of errors) assert.equal(validNoteBody(body), false);
  assert.deepEqual(
    errors.map((body) => noteBodyError(body)),
    [
      "Escreva o texto da nota.",
      "Escreva o texto da nota.",
      "A nota pode ter até 20.000 caracteres.",
      "Remova o caractere nulo da nota.",
    ],
  );
});
