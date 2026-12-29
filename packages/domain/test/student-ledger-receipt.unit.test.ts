import assert from "node:assert/strict";
import { test } from "node:test";
import {
  accountOf,
  chargeStatus,
  giveMoreTime,
  hasLaterFacts,
  NO_TERMS,
  readReceipt,
  receiptRefusal,
  receivableOn,
  withReceipt,
  withoutLastReceipt,
  takesMoney,
  type Account,
  type Charge,
  type LedgerFacts,
  type NewReceipt,
  type ReceiptAnswer,
  type ReceiptReading,
} from "../src/student-ledger/index.js";

const ID = "nov";
/** R$ 250,00 due on a Tuesday, with R$ 5,00 of late fee and 2% a month. */
const start: LedgerFacts = {
  enrollments: [
    {
      id: "m1",
      contractId: "m1",
      classes: [],
      agreed: true,
      start: "2026-08-10",
      end: "2027-08-10",
      endedOn: null,
      monthly: 25_000,
      former: [],
      rules: [{ from: null, terms: { ...NO_TERMS, lateFee: 500, interest: 500 } }],
      risk: false,
      credits: [],
    },
  ],
  charges: [
    {
      id: ID,
      kind: "TUITION",
      description: "",
      enrollmentId: "m1",
      due: "2026-11-10",
      cents: 25_000,
      own: {},
      credits: [],
      receipts: [],
      settled: null,
      canceled: false,
      past: false,
    },
  ],
};
const chargeIn = (ledger: LedgerFacts): Charge => ledger.charges[0]!;
const accountIn = (ledger: LedgerFacts): Account => accountOf(ledger, chargeIn(ledger));
type Money = { id: string; on: string; cents?: number; answer?: ReceiptAnswer };
function draft(ledger: LedgerFacts, { id, on, cents, answer }: Money): NewReceipt {
  const { expected } = receivableOn(accountIn(ledger), on);
  const received = cents ?? expected.total;
  const reading = readReceipt({ expected, received, typedFee: null, withoutFees: false });
  return {
    id,
    on,
    cents: received,
    method: "PIX",
    reading,
    expected,
    answer: answer ?? reading.answers[0] ?? null,
    agreeFrom: null,
    apart: { id: "apart", description: "" },
  };
}
const receive = (ledger: LedgerFacts, money: Money): LedgerFacts =>
  withReceipt(ledger, { charge: chargeIn(ledger), ...draft(ledger, money) });

void test("a receipt dated before another is offered only what the later one leaves open", () => {
  const later = receive(start, { id: "b", on: "2026-12-10", cents: 20_000 });
  const { expected, refusal } = receivableOn(accountIn(later), "2026-11-20");
  assert.equal(refusal, null);
  assert.ok(expected.total < 7_000, String(expected.total));
  const both = receive(later, { id: "a", on: "2026-11-20" });
  assert.deepEqual(
    chargeIn(both).receipts.map(({ id }) => id),
    ["a", "b"],
  );
  assert.equal(receivableOn(accountIn(both), "2026-12-10").expected.total, 0);
  const { excess, pending } = chargeIn(both).settled!;
  assert.deepEqual([excess, pending], [0, 0]);
});

void test("more than the later facts leave open is refused with what fits", () => {
  const later = receive(start, { id: "b", on: "2026-12-10", cents: 20_000 });
  const { expected } = receivableOn(accountIn(later), "2026-11-20");
  const typed = { ...draft(later, { id: "a", on: "2026-11-20", cents: 25_000 }), answer: null };
  const reading = { ...typed.reading, extra: 0 };
  const refusal = receiptRefusal(later, { charge: chargeIn(later), ...typed, reading });
  assert.equal(refusal?.kind, "LEFT_OVER");
  assert.ok(refusal.fitsCents <= expected.total && refusal.fitsCents > 0);
  assert.equal(withReceipt(later, { charge: chargeIn(later), ...typed, reading }), later);
});

void test("taking the last receipt back leaves the older ones as they were", () => {
  const once = receive(start, { id: "a", on: "2026-11-20", cents: 10_000 });
  const twice = receive(once, { id: "b", on: "2026-12-10" });
  const back = withoutLastReceipt(twice, ID);
  assert.deepEqual(chargeIn(back).receipts, chargeIn(once).receipts);
  assert.deepEqual(chargeIn(back).settled, chargeIn(once).settled);
  assert.equal(chargeIn(withoutLastReceipt(back, ID)).settled, null);
});

void test("an agreement after a receipt holds it in place", () => {
  const once = receive(start, { id: "a", on: "2026-11-20", cents: 10_000 });
  assert.equal(hasLaterFacts(accountIn(once)), false);
  const time = { due: "2027-01-10", today: "2026-12-10" };
  const agreed = giveMoreTime(once, { charge: chargeIn(once), ...time });
  assert.equal(hasLaterFacts(accountIn(agreed)), true);
});

const read = (received: number, on: string): ReceiptReading => {
  const { expected } = receivableOn(accountIn(start), on);
  return readReceipt({ expected, received, typedFee: null, withoutFees: false });
};
void test("an amount far above what is owed is never read as a late fee by itself", () => {
  assert.equal(read(26_500, "2026-12-10").ask, false);
  assert.equal(read(250_000, "2026-12-10").ask, true);
  assert.equal(read(26_500, "2026-11-10").ask, false);
  assert.equal(read(250_000, "2026-11-10").ask, true);
});

void test("credit fills one tuition after the other, and what is left stays with the enrollment", () => {
  const ahead = ["2026-12-10", "2027-01-10"].map((due) => ({ ...chargeIn(start), id: due, due }));
  const ledger = { ...start, charges: [...start.charges, ...ahead] };
  const paid = receive(ledger, { id: "a", on: "2026-11-10", cents: 80_000, answer: "next" });
  assert.deepEqual(
    paid.charges.map(({ credits }) => credits.map(({ cents }) => cents)),
    [[], [25_000], [25_000]],
  );
  assert.deepEqual(paid.enrollments[0]?.credits, [{ from: ID, cents: 5_000 }]);
  const covered = accountOf(paid, paid.charges[1]!);
  assert.deepEqual([chargeStatus(covered, "2027-03-01"), takesMoney(covered)], ["paid", false]);
});

/** R$ 80,00 off for paying on time, agreed for the enrollment. */
function onTime(own: Charge["own"] = {}, punctuality = 8_000): LedgerFacts {
  const [enrollment] = start.enrollments;
  const rules = [{ from: null, terms: { ...NO_TERMS, interest: 500, punctuality } }];
  const next = { ...chargeIn(start), id: "dec", due: "2026-12-10", own: {} };
  return {
    enrollments: [{ ...enrollment!, rules }],
    charges: [{ ...chargeIn(start), own }, next],
  };
}
const DAY = "2026-11-09";
const readOf = (ledger: LedgerFacts, cents: number): ReceiptReading =>
  draft(ledger, { id: "a", on: DAY, cents }).reading;

void test("on time, only the price and what was agreed for the installment match", () => {
  const agreed = onTime();
  const casesOf = (ledger: LedgerFacts, amounts: number[]): string[] =>
    amounts.map((cents) => readOf(ledger, cents).case);
  assert.deepEqual(casesOf(agreed, [16_999, 17_000, 17_001, 18_700, 19_000, 24_999, 25_000]), [
    "short",
    "early",
    "between",
    "between",
    "between",
    "between",
    "full",
  ]);
  const { punctual, extra, answers, ask } = readOf(agreed, 19_000);
  assert.deepEqual([punctual, extra, answers, ask], [8_000, 2_000, ["lower", "next"], true]);
  // The terms of the installment itself come before the ones of the contract.
  assert.deepEqual(casesOf(onTime({ punctuality: 6_000 }), [17_000, 19_000, 21_000]), [
    "short",
    "early",
    "between",
  ]);
  assert.deepEqual(casesOf(onTime({ discount: 1_000 }), [16_000, 17_000, 24_000]), [
    "early",
    "between",
    "full",
  ]);
  assert.deepEqual(casesOf(onTime({}, 0), [19_000, 25_000]), ["short", "exact"]);
});

void test("between the two, the discount is lower in this one alone, or the rest is credit", () => {
  const agreed = onTime();
  const money = { id: "a", on: DAY, cents: 19_000 };
  const lower = receive(agreed, { ...money, answer: "lower" });
  const { punctual, excess, pending, forgiven } = chargeIn(lower).settled!;
  assert.deepEqual([punctual, excess, pending, forgiven], [6_000, 0, 0, 0]);
  assert.equal(chargeStatus(accountIn(lower), DAY), "paid");
  assert.deepEqual([lower.charges[1], lower.enrollments], [agreed.charges[1], agreed.enrollments]);
  const kept = receive(agreed, { ...money, answer: "next" });
  assert.deepEqual(
    [chargeIn(kept).settled?.punctual, chargeIn(kept).settled?.excess],
    [8_000, 2_000],
  );
  assert.deepEqual(kept.charges[1]?.credits, [{ from: ID, cents: 2_000 }]);
  assert.equal(chargeStatus(accountIn(kept), DAY), "paid");
});
