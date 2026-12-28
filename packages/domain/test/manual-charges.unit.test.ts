import assert from "node:assert/strict";
import { test } from "node:test";
import { manualInterestCents, manualInterestRate } from "../src/manual-charges.js";

void test("interest typed in reais shows its share of the balance and its monthly rate", () => {
  assert.deepEqual(
    manualInterestRate({ interestCents: 500, basisCents: 25_000, overdueDays: 55 }),
    { pct: 2, monthlyPct: 1.0909 },
  );
});

void test("interest on a charge not yet overdue has no monthly rate", () => {
  assert.deepEqual(manualInterestRate({ interestCents: 250, basisCents: 25_000, overdueDays: 0 }), {
    pct: 1,
    monthlyPct: null,
  });
});

void test("without an open balance there is no rate to show", () => {
  assert.equal(manualInterestRate({ interestCents: 100, basisCents: 0, overdueDays: 3 }), null);
});

void test("a percentage of the balance becomes whole cents", () => {
  assert.equal(manualInterestCents({ pct: 1, basisCents: 25_000 }), 250);
  assert.equal(manualInterestCents({ pct: 0.333, basisCents: 10_001 }), 33);
  assert.equal(manualInterestCents({ pct: 0, basisCents: 25_000 }), 0);
});
