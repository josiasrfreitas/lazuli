import assert from "node:assert/strict";
import { test } from "node:test";
import {
  reversalChargesAgain,
  terminationFeeCents,
  terminationFeePct,
  terminationSettlement,
} from "../src/index.js";

const lines = [
  { id: "jan", dueDate: "2026-01-10", principalCents: 30_000, chargesCents: 900 },
  { id: "feb", dueDate: "2026-02-10", principalCents: 30_000, chargesCents: 300 },
  { id: "mar", dueDate: "2026-03-10", principalCents: 30_000, chargesCents: 0 },
];

void test("a tuition due on the effective date is overdue; later ones are released", () => {
  const result = terminationSettlement(lines, {
    effectiveDate: "2026-02-10",
    waivedIds: ["jan"],
    feeCents: terminationFeeCents(90_000, 20),
    retainedChargesCents: 300,
  });
  assert.deepEqual(result, {
    overdueIds: ["jan", "feb"],
    openPrincipalCents: 90_000,
    keptPrincipalCents: 30_000,
    waivedOverduePrincipalCents: 30_000,
    releasedPrincipalCents: 30_000,
    keptChargesCents: 300,
    feeCents: 18_000,
    totalCents: 48_300,
  });
});

void test("waiving everything with no fee leaves nothing to charge", () => {
  const result = terminationSettlement(lines, {
    effectiveDate: "2026-02-15",
    waivedIds: ["jan", "feb"],
    feeCents: 0,
    retainedChargesCents: 0,
  });
  assert.equal(result.totalCents, 0);
  assert.equal(result.keptChargesCents, 0);
});

void test("a fee typed in money shows the percentage it stands for", () => {
  assert.equal(terminationFeePct(90_000, 18_000), 20);
  assert.equal(terminationFeePct(120_000, 10_000), 8.33);
  assert.equal(terminationFeePct(0, 10_000), 0);
});

void test("only a receipt that never happened, for tuition already due, is owed again", () => {
  const ended = { dueDate: "2026-02-15", effectiveDate: "2026-02-15" };
  assert.equal(reversalChargesAgain({ kind: "CANCELLATION", ...ended }), true);
  assert.equal(reversalChargesAgain({ kind: "REFUND", ...ended }), false);
  assert.equal(reversalChargesAgain({ kind: "CANCELLATION", ...ended, forgiven: true }), false);
  const later = { ...ended, dueDate: "2026-02-16" };
  assert.equal(reversalChargesAgain({ kind: "CANCELLATION", ...later }), false);
});
