import assert from "node:assert/strict";
import { it } from "node:test";

import {
  ASSISTANT_CHART_POINTS,
  ASSISTANT_EVERY_ROW,
  ASSISTANT_PAGE_SIZE,
  assistantReadSchema,
} from "../src/assistant-read.js";

const read = {
  type: "read",
  conversation: "5d1c9f0e-3a53-4b7a-9c55-0f6b7f3f2a11",
  result: "r1",
  columns: ["aluno"],
  offset: 0,
};
const accepts = (limit: number): boolean =>
  assistantReadSchema.safeParse({ ...read, limit }).success;

void it("accepts today's page, the one of screens opened before it, and a shorter start", () => {
  const earlierPage = 25;
  assert.ok([ASSISTANT_PAGE_SIZE, earlierPage, 5].every((limit) => accepts(limit)));
});

void it("accepts whole results for charts and groups, and no size in between", () => {
  assert.ok([ASSISTANT_CHART_POINTS, ASSISTANT_EVERY_ROW].every((limit) => accepts(limit)));
  assert.ok(![0, 26, 100, 1000, 1.5, ASSISTANT_EVERY_ROW + 1].some((limit) => accepts(limit)));
});
