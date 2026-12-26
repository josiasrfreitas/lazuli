import assert from "node:assert/strict";
import { test } from "node:test";
import { terminationSettlement } from "../src/index.js";

const lines = [
  { id: "jan", dueDate: "2026-01-10", principalCents: 30_000, chargesCents: 900 },
  { id: "feb", dueDate: "2026-02-10", principalCents: 30_000, chargesCents: 300 },
  { id: "mar", dueDate: "2026-03-10", principalCents: 30_000, chargesCents: 0 },
];

void test("a tuition due on the effective date is overdue; later ones are released", () => {
  const result = terminationSettlement(lines, {
    effectiveDate: "2026-02-10",
    waivedIds: ["jan"],
    feePct: 20,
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
    feePct: 0,
    retainedChargesCents: 0,
  });
  assert.equal(result.totalCents, 0);
  assert.equal(result.keptChargesCents, 0);
});
