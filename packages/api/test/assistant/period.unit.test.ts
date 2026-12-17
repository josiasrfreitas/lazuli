import assert from "node:assert/strict";
import { it } from "node:test";
import { checkPeriod } from "../../src/assistant/ledger.js";

void it("enforces São Paulo month boundaries for everyone and Mondays for non-exempt staff", () => {
  const monday = new Date("2044-04-04T03:00:00.000Z");
  const start = new Date(monday.getTime() - 1);
  assert.throws(() => checkPeriod(start, { now: monday, exempt: false }), /period/i);
  assert.doesNotThrow(() => checkPeriod(start, { now: monday, exempt: true }));
  const nextMonth = new Date("2044-05-01T03:00:00.000Z");
  assert.throws(
    () => checkPeriod(new Date(nextMonth.getTime() - 1), { now: nextMonth, exempt: true }),
    /period/i,
  );
});
