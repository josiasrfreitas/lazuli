import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ALL_PERIODS,
  selectPeriod,
  type StudentPeriod,
} from "../../src/features/students/profile/student-periods-model.js";

function period(key: string, overrides: Partial<StudentPeriod> = {}): StudentPeriod {
  return {
    key,
    periodId: key,
    name: key,
    startDate: "2026-01-01",
    endDate: "2026-06-30",
    current: false,
    classes: [],
    contracts: [],
    ...overrides,
  };
}

const ended = {
  id: "ended",
  startsOn: "2025-08-01",
  endsOn: "2026-07-31",
  status: "ENDED" as const,
  orderIds: [],
};
const current = {
  id: "current",
  startsOn: "2026-05-01",
  endsOn: "2027-04-30",
  status: "CURRENT" as const,
  orderIds: [],
};
const periods = [
  period("2025.2", { contracts: [ended] }),
  period("2026.1", { contracts: [ended, current] }),
  period("2026.2", { current: true, contracts: [current] }),
];
const none = { period: null, contract: null };

void test("opens today's period and its contract in force", () => {
  const selection = selectPeriod(periods, none);
  assert.equal(selection.period?.key, "2026.2");
  assert.equal(selection.contract?.id, "current");
});

void test("follows the URL, and prefers the contract in force when a period has two", () => {
  assert.equal(selectPeriod(periods, { period: "2026.1", contract: null }).contract?.id, "current");
  assert.equal(
    selectPeriod(periods, { period: "2026.1", contract: "ended" }).contract?.id,
    "ended",
  );
  assert.equal(
    selectPeriod(periods, { period: "2025.2", contract: "current" }).contract?.id,
    "ended",
  );
});

void test("shows every contract on request or when the student has no period", () => {
  assert.deepEqual(selectPeriod(periods, { period: ALL_PERIODS, contract: null }), none);
  assert.deepEqual(selectPeriod([], none), none);
});

void test("falls back to the latest period, and a period without a contract selects none", () => {
  const past = [period("2024.2", { classes: [] }), period("2025.1")];
  const selection = selectPeriod(past, { period: "gone", contract: null });
  assert.equal(selection.period?.key, "2025.1");
  assert.equal(selection.contract, null);
});
