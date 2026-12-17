import assert from "node:assert/strict";
import { it } from "node:test";
import { WorkingCopies, checkSize, lifetime, maxBytes } from "../../src/assistant/retention.js";
void it("rejects a full replica, reclaims expired working copies and renews only the active one", (context) => {
  context.mock.timers.enable({ apis: ["Date"], now: 1 });
  const pool = new WorkingCopies<number>();
  for (let index = 0; index < 16; index++) pool.set(String(index), index);
  assert.throws(() => pool.set("other", 99), /busy/);
  context.mock.timers.tick(1000);
  pool.renew("1");
  context.mock.timers.tick(lifetime - 1000);
  assert.equal(pool.get("0"), undefined);
  assert.equal(pool.get("1"), 1);
  pool.set("new", 99);
  assert.equal(pool.get("new"), 99);
});
void it("includes map entries and UTF-8 bytes in the working-copy ceiling", () => {
  const results = new Map([["r1", "á".repeat(maxBytes / 2)]]);
  assert.throws(() => checkSize({ results }), /size/);
});
