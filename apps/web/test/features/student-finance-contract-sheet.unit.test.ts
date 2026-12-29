import assert from "node:assert/strict";
import { test } from "node:test";
import { byDate } from "@lazuli/domain/student-ledger";
import {
  contractSheet,
  firstOpen,
  openIn,
  rebased,
  withScholarship,
  type ContractOnRecord,
} from "../../src/features/students/finance/sheet-fix.js";
import { fixInput, pctOf, reasonFor } from "../../src/features/students/finance/sheet-fix-save.js";
import { recounted, toTotal, withTotal } from "../../src/features/students/finance/sheet-price.js";
import {
  moved,
  removed,
  replan,
  withAmount,
  withTerms,
  type SheetState,
} from "../../src/features/students/finance/sheet-state.js";
import type { ContractTermsPatch } from "@lazuli/validators";
import type { RestructureInput } from "../../src/features/students/profile/contract-schedule-model.js";
import { contractOf } from "../support/student-contract.js";
import { TODAY, chargeId, paid, studentLedger, tuition } from "../support/student-ledger.js";

/** One paid, one overdue, and three still to come. */
const CHARGES = [
  paid(1, { due: "2026-10-10" }),
  tuition(2, { due: "2026-11-10" }),
  tuition(3, { due: "2027-01-10" }),
  tuition(4, { due: "2027-02-10" }),
  tuition(5, { due: "2027-03-10" }),
];
type Opened = { initial: SheetState; contract: ContractOnRecord };
function opened(patch: Partial<ContractOnRecord["terms"]> = {}, charges = CHARGES): Opened {
  const ledger = studentLedger(charges);
  const contract = contractOf(ledger, patch);
  const initial = contractSheet(ledger.enrollments[0]!, {
    contract,
    today: TODAY,
    mine: byDate(charges),
  });
  return { initial, contract };
}
const sent = (
  change: (state: SheetState) => SheetState,
  { initial, contract }: Opened = opened(),
): RestructureInput => fixInput({ state: change(initial), initial, contract });
const amounts = ({ operations }: RestructureInput): [string, number | undefined][] =>
  operations.flatMap((row) =>
    row.type === "MOVE" ? [[row.installmentId, row.amountCents] as [string, number]] : [],
  );
const termsOf = ({ operations }: RestructureInput): object | undefined =>
  operations.find((row) => row.type === "SET_TERMS");
const only = (terms: object): object => ({
  type: "SET_TERMS",
  terms,
  scope: "UPCOMING",
  keepOwn: true,
});

void test("a contract nobody touched has nothing to send", () => {
  const input = sent((state) => state);
  assert.deepEqual([input.operations, input.extendEndsOn], [[], undefined]);
});

void test("another tuition reaches what is still to come, never the paid or the overdue", () => {
  const input = sent((state) => withAmount(state, 30_000));
  assert.deepEqual(amounts(input), [
    [chargeId(3), 30_000],
    [chargeId(4), 30_000],
    [chargeId(5), 30_000],
  ]);
  const { terms } = termsOf(input) as { terms: Record<string, number> };
  assert.equal(terms.monthlyAmountCents, 30_000);
  for (const limit of ["tuitionCeilingCents", "maximumDiscountPct", "cancellationFeePct"])
    assert.equal(limit in terms, false, limit);
});

void test("a fixed discount goes as itself, and leaves the amounts alone", () => {
  const input = sent((state) => withTerms(state, { ...state.terms, discount: 2_000 }));
  assert.deepEqual(amounts(input), []);
  const { terms } = termsOf(input) as { terms: Record<string, number> };
  assert.equal(terms.fixedDiscountCents, 2_000);
});

void test("interest in reais goes as the percentage that gives back the same reais", () => {
  const input = sent((state) => withTerms(state, { ...state.terms, interest: 333 }));
  assert.deepEqual(termsOf(input), only({ interestRatePctMonthly: 1.332 }));
  assert.equal(Math.round((25_000 * 1.332) / 100), 333);
});

const inMoney = (base: number, pct: number): number => Math.round((base * pct) / 100);
void test("reais are never refused nor off by a cent, whatever the tuition", () => {
  for (const base of [9_990, 25_000, 33_333, 87_654])
    for (let cents = 1; cents < base; cents += 97)
      assert.equal(inMoney(base, pctOf(cents, { base, known: null, inMoney })!), cents);
});

void test("fewer installments take out the last, and more go after it", () => {
  const plan = { first: "2027-01-10" };
  const fewer = sent((state) => recounted(state, { ...plan, count: 4 }));
  assert.deepEqual(fewer.operations, [{ type: "REMOVE", installmentId: chargeId(5) }]);
  const more = sent((state) => recounted(state, { ...plan, count: 7 }));
  assert.deepEqual(
    more.operations.map((row) => row.type === "ADD" && [row.dueDate, row.amountCents]),
    [
      ["2027-04-10", 25_000],
      ["2027-05-10", 25_000],
    ],
  );
});

void test("another date and another number never reach the overdue", () => {
  const { initial } = opened();
  assert.equal(firstOpen(initial), "2027-01-10");
  assert.deepEqual(sent((state) => replan(state, { first: "2027-01-20", count: 5 })).operations, [
    // From the first one to come on.
    { type: "SHIFT", installmentId: chargeId(3), dueDay: 20 },
  ]);
  const fewer = sent((state) => recounted(state, { first: "2027-01-10", count: 1 }));
  assert.deepEqual(
    fewer.operations.map((row) => row.type === "REMOVE" && row.installmentId),
    [chargeId(3), chargeId(4), chargeId(5)],
  );
});

void test("by total, what was paid and what is overdue count, and the rest is divided", () => {
  const input = sent((state) => withTotal(toTotal(state), 140_000)!);
  assert.deepEqual(amounts(input), [
    [chargeId(3), 30_000],
    [chargeId(4), 30_000],
    [chargeId(5), 30_000],
  ]);
  const { terms } = termsOf(input) as { terms: Record<string, boolean> };
  assert.equal(terms.pricedByTotal, true);
});

void test("one paid in the middle keeps its date and its amount", () => {
  const charges = CHARGES.map((row) => (row.id === chargeId(4) ? paid(4, { due: row.due }) : row));
  const input = sent((state) => withAmount(state, 30_000), opened({}, charges));
  assert.deepEqual(
    amounts(input).map(([id]) => id),
    [chargeId(3), chargeId(5)],
  );
});

void test("a date, one taken out and another end are each their own change", () => {
  const { state } = moved(opened().initial, { id: chargeId(5), due: "2027-03-15" });
  assert.deepEqual(sent(() => state).operations, [
    { type: "MOVE", installmentId: chargeId(5), dueDate: "2027-03-15" },
  ]);
  assert.deepEqual(sent((now) => removed(now, chargeId(3))).operations, [
    { type: "REMOVE", installmentId: chargeId(3) },
  ]);
  const input = sent((now) => ({ ...now, end: "2027-06-30" }));
  assert.deepEqual([input.operations, input.extendEndsOn], [[], "2027-06-30"]);
});

void test("a full scholarship takes out what is to come, and never what is owed", () => {
  const input = sent((state) => withScholarship(state, 100));
  assert.deepEqual(
    input.operations.flatMap((row) => (row.type === "REMOVE" ? [row.installmentId] : [])),
    [chargeId(3), chargeId(4), chargeId(5)],
  );
  const { terms } = termsOf(input) as { terms: ContractTermsPatch };
  assert.equal(terms.scholarshipPct, 100);
  // The server asks for one, and nobody is stopped for not writing it.
  assert.ok(terms.scholarshipAgreement);
});

void test("an installment this sheet has not read is never taken out", () => {
  const { initial } = opened({}, CHARGES.slice(0, 4));
  const { contract } = opened();
  assert.deepEqual(fixInput({ state: initial, initial, contract }).operations, []);
});

void test("what was typed goes over the contract somebody else changed", () => {
  const before = opened().initial;
  const typed = withAmount(before, 30_000);
  const after = opened(
    {},
    CHARGES.map((row) => (row.id === chargeId(3) ? paid(3, { due: row.due }) : row)),
  );
  const state = rebased(typed, { from: before, to: after.initial });
  assert.equal(state.monthly, 30_000);
  const cents = (id: string): number | undefined => state.rows.find((row) => row.id === id)?.cents;
  assert.deepEqual([cents(chargeId(3)), cents(chargeId(4))], [25_000, 30_000]);
  assert.equal(openIn(state).length, 3);
});

void test("the history always has a reason the server takes", () => {
  assert.equal(reasonFor("", "3 parcelas mudam"), "3 parcelas mudam");
  assert.equal(reasonFor("ok", "3 parcelas mudam"), "ok. 3 parcelas mudam");
  assert.equal(reasonFor(" Pedido da mãe ", "3 parcelas mudam"), "Pedido da mãe");
  assert.ok(reasonFor("", "").length >= 5);
});
