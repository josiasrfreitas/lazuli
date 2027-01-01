import assert from "node:assert/strict";
import { it } from "node:test";
import {
  deriveFirstDueDate,
  generateInstallments,
  FINANCE_DUE_DAYS,
} from "../src/installment-generation.js";
import { addCalendarMonths, monthlyDueDate } from "../src/monthly-contract.js";
import { addMonths, addDays, daysBetween } from "../src/student-ledger/dates.js";

void it("clamps February and restores the agreed day in March", () => {
  for (const [year, last] of [
    ["2026", "28"],
    ["2028", "29"],
  ] as const) {
    const february = `${year}-02-${last}`;
    for (const day of [30, 31]) {
      const january = `${year}-01-${day}`;
      const march = `${year}-03-${day}`;
      assert.equal(addCalendarMonths(january, 1), february);
      assert.equal(addMonths(january, 1), february);
      assert.equal(addCalendarMonths(january, 2), march);
      assert.equal(monthlyDueDate(february, { index: 1, dueDay: day }), march);
      assert.equal(addMonths(february, { months: 1, day }), march);
      assert.equal(addMonths(february, { months: -1, day }), january);
    }
  }
});

void it("crosses years in both directions and leaves equal dates unchanged", () => {
  for (const shift of [addCalendarMonths, addMonths]) {
    assert.equal(shift("2026-01-31", -1), "2025-12-31");
    assert.equal(shift("2025-12-31", 1), "2026-01-31");
    assert.equal(shift("2026-01-31", 0), "2026-01-31");
  }
  assert.equal(addDays("2026-01-01", -1), "2025-12-31");
  assert.equal(daysBetween("2026-01-01", "2025-12-31"), -1);
  assert.equal(daysBetween("2026-01-01", "2026-01-01"), 0);
});

void it("starts strictly after the agreed day for every supported installment day", () => {
  for (const dueDay of FINANCE_DUE_DAYS) {
    const day = String(dueDay).padStart(2, "0");
    const startDate = `2025-12-${day}`;
    const first = `2026-01-${day}`;
    assert.equal(deriveFirstDueDate({ startDate, dueDay }), first);
    assert.equal(addCalendarMonths(startDate, 1), first);
    assert.equal(addMonths(startDate, 1), first);
    const rows = generateInstallments({
      startDate,
      dueDay,
      installmentCount: 3,
      principalAmountCents: 100,
    });
    assert.deepEqual(
      rows.map((row) => row.dueDate),
      [first, `2026-02-${day}`, `2026-03-${day}`],
    );
  }
});

void it("keeps early years in their own century and writes four digits", () => {
  assert.equal(addCalendarMonths("0000-01-31", 1), "0000-02-29");
  assert.equal(addMonths("0000-01-31", 1), "0000-02-29");
  assert.equal(deriveFirstDueDate({ startDate: "0099-01-01", dueDay: 5 }), "0099-01-05");
  assert.equal(deriveFirstDueDate({ startDate: "0999-01-01", dueDay: 5 }), "0999-01-05");
  const rows = generateInstallments({
    startDate: "0099-12-01",
    dueDay: 5,
    installmentCount: 2,
    principalAmountCents: 100,
  });
  assert.deepEqual(
    rows.map((row) => row.dueDate),
    ["0099-12-05", "0100-01-05"],
  );
});

void it("keeps calendar parity in every month from 1900 through 2100", () => {
  for (let year = 1900; year <= 2100; year += 1) {
    for (let month = 0; month < 12; month += 1) {
      const start = new Date(Date.UTC(year, month, 5)).toISOString().slice(0, 10);
      const next = new Date(Date.UTC(year, month + 1, 5)).toISOString().slice(0, 10);
      const end = new Date(Date.UTC(year, month + 2, 0)).toISOString().slice(0, 10);
      assert.equal(deriveFirstDueDate({ startDate: start, dueDay: 5 }), next);
      assert.equal(addCalendarMonths(start, 1), next);
      assert.equal(addMonths(start, 1), next);
      assert.equal(monthlyDueDate(start, { index: 1, dueDay: 31 }), end);
      assert.equal(addMonths(start, { months: 1, day: 31 }), end);
    }
  }
});
