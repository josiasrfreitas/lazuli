import assert from "node:assert/strict";
import { it } from "node:test";
import {
  isAtLeastTomorrowInSaoPaulo,
  saoPauloDateOnly,
  sessionEndInstant,
} from "../src/session-time.js";
import { addDays, daysBetween, monthKey } from "../src/student-ledger/dates.js";

void it("keeps the stored UTC date distinct from the school clock", () => {
  const midnight = new Date("2026-01-01T00:00:00Z");
  assert.equal(saoPauloDateOnly(midnight), "2025-12-31");
  assert.equal(isAtLeastTomorrowInSaoPaulo({ targetDate: midnight, now: midnight }), true);
  for (const date of [midnight, midnight.toISOString()]) {
    assert.equal(
      sessionEndInstant({ date, endTime: "12:00" }).toISOString(),
      "2026-01-01T15:00:00.000Z",
    );
  }
});

void it("counts signed civil days across months, leap days and year changes", () => {
  assert.equal(addDays("2026-01-01", -1), "2025-12-31");
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(daysBetween("2028-03-01", "2028-02-28"), -2);
  assert.equal(daysBetween("2026-01-01", "2026-01-01"), 0);
  assert.equal(monthKey("2026-01-01"), "2026-01");
});
