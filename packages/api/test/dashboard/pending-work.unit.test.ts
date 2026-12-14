import assert from "node:assert/strict";
import { it } from "node:test";
import * as pending from "../../src/dashboard/pending-work.js";

void it("isolates a rejected formation read without leaking its error or dropping other queues", async () => {
  const other = { key: "documents", count: 2, items: [], hasMore: true } as const;
  const groups = await Promise.all([
    pending.pendingSource("formation", () => Promise.reject(new Error("private detail"))),
    pending.pendingSource("documents", () => Promise.resolve({ ...other, items: [] })),
  ]);
  assert.deepEqual(groups, [
    { key: "formation", failed: true, count: 0, items: [], hasMore: false },
    other,
  ]);
});
