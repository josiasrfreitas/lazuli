import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  contractRestructureConfirmSchema,
  contractRestructurePreviewSchema,
} from "../src/contract-restructure.js";
import { financeSettingsInputSchema } from "../src/finance-settings.js";

const contractId = randomUUID();
const defaults = {
  interestRatePctMonthly: 1,
  cancellationFeePct: 30,
  maximumDiscountPct: 20,
  tuitionCeilingCents: 20000,
};
function termsRequest(terms: object): object {
  return { contractId, operations: [{ type: "SET_TERMS", scope: "UPCOMING", terms }] };
}

void test("permits zero and fractional percentages but requires whole cents and a reason", () => {
  const patch = { fixedLateFeeCents: 0, interestRatePctMonthly: 1.1234, cancellationFeePct: 0 };
  const values = termsRequest(patch);
  assert.deepEqual(contractRestructurePreviewSchema.parse(values), values);
  const confirmation = { ...values, version: "abc", commandId: randomUUID(), reason: "   " };
  assert.equal(contractRestructureConfirmSchema.safeParse(confirmation).success, false);
  assert.equal(contractRestructurePreviewSchema.safeParse(termsRequest({})).success, false);
  assert.equal(
    contractRestructurePreviewSchema.safeParse(termsRequest({ interestRatePctMonthly: 1.12345 }))
      .success,
    false,
  );
  assert.equal(
    contractRestructurePreviewSchema.safeParse(termsRequest({ scholarshipPct: 101 })).success,
    false,
  );
});
void test("interest and punctuality can each be left without a term, which is not zero", () => {
  for (const terms of [{ interestRatePctMonthly: null }, { punctualityDiscountPct: null }]) {
    const values = termsRequest(terms);
    assert.deepEqual(contractRestructurePreviewSchema.parse(values), values);
  }
  assert.equal(
    contractRestructurePreviewSchema.safeParse(termsRequest({ tuitionCeilingCents: null })).success,
    false,
  );
});
for (const fixedLateFeeCents of [-1, 0.5, 2147483648]) {
  void test(`rejects a fixed late fee of ${fixedLateFeeCents} in school and contract settings`, () => {
    assert.equal(
      financeSettingsInputSchema.safeParse({ ...defaults, fixedLateFeeCents }).success,
      false,
    );
    assert.equal(
      contractRestructurePreviewSchema.safeParse(termsRequest({ fixedLateFeeCents })).success,
      false,
    );
  });
}
void test("older settings edits can omit the fee without resetting it", () => {
  assert.deepEqual(financeSettingsInputSchema.parse(defaults), defaults);
  const school = { ...defaults, fixedLateFeeCents: 500 };
  assert.deepEqual(financeSettingsInputSchema.parse(school), school);
});

void test("accepts a date-only move and an extension alone, but never an empty request", () => {
  const move = { type: "MOVE", installmentId: randomUUID(), dueDate: "2026-03-25" };
  const values = { contractId, operations: [move] };
  assert.deepEqual(contractRestructurePreviewSchema.parse(values), values);
  const confirmation = { version: "abc", commandId: randomUUID(), reason: "Acordo com a família" };
  const accepts = (request: object): boolean[] => [
    contractRestructurePreviewSchema.safeParse(request).success,
    contractRestructureConfirmSchema.safeParse({ ...request, ...confirmation }).success,
  ];
  const extension = { contractId, operations: [], extendEndsOn: "2027-03-31" };
  assert.deepEqual(accepts(extension), [true, true]);
  assert.deepEqual(accepts({ contractId, operations: [] }), [false, false]);
  assert.deepEqual(accepts({ contractId, operations: [{ ...move, amountCents: 0 }] }), [
    false,
    false,
  ]);
});

void test("lets the server describe a small edit and accepts an amount without a date", () => {
  const edit = {
    contractId,
    operations: [{ type: "MOVE", installmentId: randomUUID(), amountCents: 45_000 }],
    version: "abc",
    commandId: randomUUID(),
  };
  assert.deepEqual(contractRestructureConfirmSchema.parse(edit), edit);
});
