import assert from "node:assert/strict";
import test from "node:test";

import { normalizeChatQuestion } from "../src/chat-question.js";

void test("preserves three lines while trimming and collapsing horizontal spaces", () => {
  assert.equal(
    normalizeChatQuestion("  Compare  as\tturmas  \n  A\t\n B "),
    "Compare as turmas\nA\nB",
  );
});

void test("normalizes CRLF and lone CR to LF", () => {
  assert.equal(normalizeChatQuestion("A\r\nB\rC"), "A\nB\nC");
});

void test("removes invisible and bidi controls without joining lines", () => {
  assert.equal(normalizeChatQuestion("A\u200B\n\u202EB"), "A\nB");
});

void test("reduces twenty blank lines to one", () => {
  assert.equal(normalizeChatQuestion("A" + "\n".repeat(21) + "B"), "A\n\nB");
});
