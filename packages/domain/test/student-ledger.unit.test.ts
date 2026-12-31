import assert from "node:assert/strict";
import { test } from "node:test";
import {
  NOTHING_SETTLED,
  NO_TERMS,
  accountOf,
  asMoreTime,
  askedCharges,
  chargeStatus,
  changesBetween,
  closeEnrollment,
  creditOf,
  expectedOn,
  feesToAgree,
  flipChange,
  freeCredits,
  giveMoreTime,
  givenBack,
  isWeekendDelay,
  ledgerSummary,
  overdueReached,
  matchDues,
  readReceipt,
  remainingOf as remainingOfAccount,
  owedAround,
  placesOf,
  removeEnrollment,
  statusAfterClosing,
  statusAfterUndoing,
  reorder,
  rewindTo,
  sameFacts,
  stretched,
  paidAfterTime,
  postpone,
  surplusTargets,
  takeTimeBack,
  termOf,
  withMonthly,
  withAllFreeCredit,
  withFreeCredit,
  withReceipt,
  withSpreadReceipt,
  withTermFrom,
  withTerms,
  withoutLastReceipt,
  type Account,
  type AgreedFees,
  type Charge,
  type Expected,
  type LedgerEnrollment,
  type LedgerFacts,
  type NewReceipt,
  type ReceiptAnswer,
  type RecordedLedger,
} from "../src/student-ledger/index.js";

const TODAY = "2026-12-26";
/** The charge that the timelines below are of. */
const ONE = "a";
const TERMS = { lateFee: 500, interest: 250, punctuality: 2500, discount: null };

function charge(id: string, due: string): Charge {
  return {
    id,
    kind: "TUITION",
    description: "",
    enrollmentId: "m1",
    due,
    cents: 25_000,
    own: {},
    credits: [],
    receipts: [],
    settled: null,
    canceled: false,
    past: false,
  };
}
function enrollment(patch: Partial<LedgerEnrollment> = {}): LedgerEnrollment {
  return {
    id: "m1",
    contractId: "m1",
    classes: [],
    agreed: true,
    start: "2026-11-10",
    end: "2027-02-10",
    endedOn: null,
    monthly: 25_000,
    former: [],
    rules: [{ from: null, terms: TERMS }],
    risk: false,
    credits: [],
    ...patch,
  };
}
function ledger(patch: Partial<LedgerFacts> = {}): LedgerFacts {
  return {
    enrollments: [enrollment()],
    charges: [
      charge("nov", "2026-11-10"),
      charge("dez", "2026-12-10"),
      charge("jan", "2027-01-11"),
      charge("fev", "2027-02-10"),
    ],
    ...patch,
  };
}
/** One charge by itself, with the enrollment it follows. */
const alone = (item: Charge, agreed?: LedgerEnrollment): Account =>
  accountOf({ charges: [item], enrollments: agreed ? [agreed] : [] }, item);
const remainingOf = (item: Charge, agreed: LedgerEnrollment | undefined): number =>
  remainingOfAccount(alone(item, agreed));
const quoteIn = (facts: LedgerFacts, { id, on }: { id: string; on: string }): Expected =>
  expectedOn(accountOf(facts, row(facts, id)), on);
const row = ({ charges }: LedgerFacts, id: string): Charge => {
  const found = charges.find((item) => item.id === id);
  assert.ok(found);
  return found;
};
function receive(
  facts: LedgerFacts,
  {
    id,
    patch,
    ...money
  }: {
    id: string;
    on: string;
    cents: number;
    answer?: ReceiptAnswer;
    withoutFees?: boolean;
    patch?: Partial<NewReceipt>;
  },
): LedgerFacts {
  const paid = row(facts, id);
  const expected = quoteIn(facts, { id, on: money.on });
  const reading = readReceipt({
    expected,
    received: money.cents,
    typedFee: null,
    withoutFees: money.withoutFees ?? false,
  });
  return withReceipt(facts, {
    charge: paid,
    id: `r-${id}`,
    on: money.on,
    cents: money.cents,
    method: "PIX",
    reading,
    answer: money.answer ?? reading.answers[0] ?? null,
    expected,
    agreeFrom: null,
    apart: { id: "apart", description: "Multa e juros" },
    ...patch,
  });
}

void test("late fee and interest follow the agreement, by the day", () => {
  const expected = expectedOn(alone(charge("a", "2026-12-10"), enrollment()), "2026-12-12");
  assert.deepEqual([expected.lateFee, expected.interest, expected.total], [500, 17, 25_517]);
});

void test("fees need an agreement, even for a charge written after the fact", () => {
  const written = { ...charge("a", "2026-12-10"), past: true };
  assert.equal(expectedOn(alone(written, enrollment()), "2026-12-12").total, 25_517);
  assert.equal(expectedOn(alone({ ...written, enrollmentId: null }), TODAY).total, 25_000);
});

const lateFeeIn = (facts: LedgerFacts, id: string): number | null =>
  termOf({ charge: row(facts, id), enrollment: facts.enrollments[0] }, "lateFee");
void test("fees agreed with a payment reach what is still to come, or the overdue ones too", () => {
  const paid = { on: "2026-12-16", cents: 26_000 };
  const ahead = receive(ledger(), { id: "nov", ...paid, patch: { agreeFrom: TODAY } });
  assert.equal(lateFeeIn(ahead, "dez"), 500);
  assert.notEqual(lateFeeIn(ahead, "jan"), 500);
  const all = receive(ledger(), { id: "nov", ...paid, patch: { agreeFrom: "2026-12-10" } });
  assert.notEqual(lateFeeIn(all, "dez"), 500);
  // The contract has one set of terms, so the agreement is of the installments.
  assert.deepEqual(ahead.enrollments, ledger().enrollments);
});

const agreeing = (
  id: string,
  {
    on,
    lateFee,
    interest,
    facts = ledger(),
  }: { on: string; lateFee: number; interest: number; facts?: LedgerFacts },
): AgreedFees | null => {
  const expected = quoteIn(facts, { id, on });
  return feesToAgree(facts, {
    charge: row(facts, id),
    reading: { lateFee, interest },
    expected,
    from: TODAY,
  });
};
void test("only what makes sense by the month becomes an agreement", () => {
  // 15 days late: R$ 5,00 is R$ 10,00 by the month.
  const on = "2026-12-25";
  const fees = agreeing("dez", { on, lateFee: 500, interest: 500 });
  assert.deepEqual([fees?.lateFee, fees?.interest, fees?.interestKept], [500, 1000, false]);
  assert.deepEqual(
    fees?.rows.map(({ id }) => id),
    ["jan", "fev"],
  );
  // Just as agreed, by the days, or let go this time.
  assert.equal(agreeing("dez", { on, lateFee: 500, interest: 125 }), null);
  assert.equal(agreeing("dez", { on, lateFee: 0, interest: 0 }), null);
  // R$ 30,00 for 2 days would be R$ 450,00 by the month.
  const short = { on: "2026-12-12", interest: 3000 };
  assert.equal(agreeing("dez", { ...short, lateFee: 500 }), null);
  const fee = agreeing("dez", { ...short, lateFee: 800 });
  assert.deepEqual([fee?.lateFee, fee?.interest, fee?.interestKept], [800, 250, true]);
  // R$ 3,00 for the same 2 days would still be 18% by the month.
  assert.equal(agreeing("dez", { ...short, lateFee: 500, interest: 300 }), null);
});

const FEES = { on: "2026-12-25", lateFee: 800, interest: 500 };
const patched = (id: string, patch: Partial<Charge>): LedgerFacts => ({
  ...ledger(),
  charges: ledger().charges.map((item) => (item.id === id ? { ...item, ...patch } : item)),
});
void test("fees over only a part of the price, or over a new date, are no agreement", () => {
  assert.notEqual(agreeing("dez", FEES), null);
  // The late fee was already paid, and the interest runs over what is left.
  const part = receive(ledger(), { id: "dez", on: "2026-12-15", cents: 10_000, answer: "open" });
  assert.equal(agreeing("dez", { ...FEES, facts: part }), null);
  const credited = patched("dez", { credits: [{ from: "nov", cents: 10_000 }] });
  assert.equal(agreeing("dez", { ...FEES, facts: credited }), null);
  assert.equal(agreeing("jan", { ...FEES, on: "2027-01-11" }), null);
  const extended = patched("dez", {
    extended: { on: "2026-12-09", owed: 0, from: "2026-12-10" },
  });
  assert.equal(agreeing("dez", { ...FEES, facts: extended }), null);
});

void test("one with another discount, for any day or for paying in time, was agreed apart", () => {
  const free = enrollment({ rules: [{ from: null, terms: { ...TERMS, interest: null } }] });
  const reached = (own: Charge["own"]): string[] | undefined =>
    agreeing("dez", {
      ...FEES,
      facts: { ...patched("jan", { own }), enrollments: [free] },
    })?.rows.map(({ id }) => id);
  assert.deepEqual(reached({}), ["jan", "fev"]);
  assert.deepEqual(reached({ discount: 0 }), ["jan", "fev"]);
  assert.deepEqual(reached({ discount: 5_000 }), ["fev"]);
  assert.deepEqual(reached({ punctuality: 0 }), ["fev"]);
});

void test("the most interest for a month is over the price without its fixed discount", () => {
  const terms = { ...TERMS, discount: 12_500 };
  const facts = ledger({ enrollments: [enrollment({ rules: [{ from: null, terms }] })] });
  // 15 days late: R$ 12,50 is R$ 25,00 by the month, 20% of the R$ 125,00 that interest runs over.
  const above = agreeing("dez", { ...FEES, interest: 1250, facts });
  assert.deepEqual([above?.interest, above?.interestKept], [250, true]);
  const most = agreeing("dez", { ...FEES, interest: 625, facts });
  assert.deepEqual([most?.interest, most?.interestKept], [1250, false]);
  const next = { ...facts, charges: most?.rows ?? [] };
  assert.equal(accountOf(next, row(next, "jan")).history.terms.monthlyPct, 10);
});

void test("one still to come with credit in it keeps the fees it has", () => {
  const facts = patched("jan", { credits: [{ from: "nov", cents: 10_000 }] });
  const fees = agreeing("dez", { ...FEES, facts });
  assert.deepEqual(
    fees?.rows.map(({ id }) => id),
    ["fev"],
  );
});

void test("only a weekend due date can wait for Monday", () => {
  // 2026-12-12 is a Saturday.
  assert.ok(isWeekendDelay("2026-12-12", "2026-12-14"));
  assert.ok(isWeekendDelay("2026-12-13", "2026-12-14"));
  assert.ok(!isWeekendDelay("2026-12-12", "2026-12-15"));
  assert.ok(!isWeekendDelay("2026-12-11", "2026-12-14"));
  assert.ok(!isWeekendDelay("2026-12-12", "2026-12-12"));
});

void test("a short payment leaves the rest open and nothing accrues on it", () => {
  const next = receive(ledger(), { id: "dez", on: "2026-12-10", cents: 10_000 });
  assert.equal(remainingOf(row(next, "dez"), next.enrollments[0]), 15_000);
  assert.equal(chargeStatus(alone(row(next, "dez"), next.enrollments[0]), TODAY), "partial");
  // On time the discount still counts; it only goes to the payment that settles the charge.
  assert.equal(quoteIn(next, { id: "dez", on: "2026-12-10" }).total, 12_500);
  // From the due date on, 16 days over what is still open, plus the late fee.
  const owed = quoteIn(next, { id: "dez", on: TODAY });
  assert.deepEqual([owed.base, owed.lateFee, owed.interest], [15_000, 500, 80]);
});

void test("a late short payment settles fees first, and interest goes on over the rest", () => {
  const next = receive(ledger(), { id: "dez", on: "2026-12-16", cents: 10_550 });
  assert.deepEqual(row(next, "dez").settled, {
    punctual: 0,
    lateFee: 500,
    interest: 50,
    forgiven: 0,
    excess: 0,
    pending: 0,
  });
  assert.equal(remainingOf(row(next, "dez"), next.enrollments[0]), 15_000);
  const owed = quoteIn(next, { id: "dez", on: TODAY });
  assert.deepEqual([owed.days, owed.lateFee, owed.interest, owed.total], [10, 0, 50, 15_050]);
});

void test("a fixed discount does not shrink the interest of what a short payment left", () => {
  const terms = { lateFee: null, interest: 600, punctuality: null, discount: 5000 };
  const agreed = enrollment({ rules: [{ from: null, terms }] });
  const whole = { ...charge("a", "2026-11-10"), cents: 30_000 };
  assert.equal(expectedOn(alone(whole, agreed), "2026-12-10").interest, 600);
  const receipts = [{ id: "r", on: "2026-11-10", cents: 100, method: "PIX" }];
  const short = expectedOn(alone({ ...whole, receipts }, agreed), "2026-12-10");
  assert.deepEqual([short.base, short.interest], [24_900, 598]);
});

void test("fees that a payment did not reach are still owed", () => {
  const next = receive(ledger(), { id: "dez", on: "2026-12-16", cents: 200 });
  assert.equal(row(next, "dez").settled?.pending, 350);
  const again = quoteIn(next, { id: "dez", on: "2026-12-16" });
  assert.deepEqual([again.base, again.lateFee, again.interest], [25_000, 300, 50]);
  const done = receive(next, { id: "dez", on: "2026-12-16", cents: 25_350 });
  assert.equal(chargeStatus(alone(row(done, "dez"), done.enrollments[0]), TODAY), "paid");
});

void test("forgiving a short payment closes the charge", () => {
  const next = receive(ledger(), { id: "dez", on: "2026-12-16", cents: 21_000, answer: "forgive" });
  assert.equal(chargeStatus(alone(row(next, "dez"), next.enrollments[0]), TODAY), "paid");
  assert.equal(row(next, "dez").settled?.forgiven, 4000);
});

void test("choosing no fees never splits what is above into late fee and interest", () => {
  const expected = expectedOn(alone(charge("a", "2026-12-10"), enrollment()), "2026-12-14");
  const input = { expected, received: 26_500, typedFee: null };
  assert.deepEqual(readReceipt({ ...input, withoutFees: false }).answers[0], "fee");
  const reading = readReceipt({ ...input, withoutFees: true });
  assert.equal(reading.ask, true);
  assert.equal(reading.answers[0], "next");
  const next = receive(ledger(), {
    id: "dez",
    on: "2026-12-14",
    cents: 26_500,
    answer: "next",
    withoutFees: true,
  });
  assert.deepEqual(row(next, "dez").settled, {
    punctual: 0,
    lateFee: 0,
    interest: 0,
    forgiven: 0,
    excess: 1500,
    pending: 0,
  });
  assert.equal(creditOf(row(next, "jan")), 1500);
});

void test("credit goes back with the receipt it came from", () => {
  const paid = receive(ledger(), { id: "dez", on: "2026-12-10", cents: 26_500, answer: "next" });
  assert.equal(creditOf(row(paid, "jan")), 1500);
  const { charges, enrollments } = withoutLastReceipt(paid, "dez");
  assert.ok(sameFacts({ charges, enrollments }, ledger()));
});

void test("credit without a next installment stays with the enrollment", () => {
  const paid = receive(ledger(), { id: "fev", on: "2027-02-10", cents: 26_500, answer: "next" });
  assert.deepEqual(paid.enrollments[0]?.credits, [{ from: "fev", cents: 1500 }]);
});

void test("closing takes the credit of a cancelled installment off the overdue one", () => {
  const paid = receive(ledger(), { id: "nov", on: "2026-11-10", cents: 26_500, answer: "next" });
  const moved = {
    ...paid,
    charges: paid.charges.map((item) => {
      if (item.id === "dez") return { ...item, credits: [] };
      return item.id === "jan" ? { ...item, credits: row(paid, "dez").credits } : item;
    }),
  };
  const closing = { enrollmentId: "m1", on: TODAY, coming: "cancel", fee: null } as const;
  const kept = closeEnrollment(moved, { ...closing, overdue: "keep" });
  assert.equal(kept.canceled, 2);
  assert.equal(creditOf(row(kept.ledger, "dez")), 1500);
  assert.equal(creditOf(row(kept.ledger, "jan")), 0);
  assert.equal(expectedOn(alone(row(kept.ledger, "dez"), enrollment()), "2026-12-10").base, 23_500);
  const all = closeEnrollment(moved, { ...closing, overdue: "cancel" });
  assert.equal(all.credit.left, 1500);
  assert.deepEqual(all.ledger.enrollments[0]?.credits, [{ from: "nov", cents: 1500 }]);
});

void test("the fee for leaving can take the credit", () => {
  const start = ledger({
    charges: [{ ...charge("jan", "2027-01-11"), credits: [{ from: "x", cents: 1500 }] }],
  });
  const closed = closeEnrollment(start, {
    enrollmentId: "m1",
    on: TODAY,
    overdue: "keep",
    coming: "cancel",
    fee: { id: "fee", cents: 5000, description: "Multa de rescisão" },
  });
  assert.equal(creditOf(row(closed.ledger, "fee")), 1500);
  assert.equal(closed.credit.left, 0);
});

void test("one charge takes the place of several, with the credit they had", () => {
  const start = ledger({
    charges: [
      { ...charge("nov", "2026-11-10"), credits: [{ from: "x", cents: 1500 }] },
      charge("dez", "2026-12-10"),
    ],
  });
  const { overdue } = owedAround(start, { enrollmentId: "m1", on: "2026-12-20" });
  const cents = overdue.reduce((sum, row) => sum + row.cents, 0);
  const closed = closeEnrollment(start, {
    enrollmentId: "m1",
    on: "2026-12-20",
    overdue: "keep",
    coming: "cancel",
    fee: null,
    joined: { id: "all", cents, description: "", due: "2027-01-20", chargeIds: ["nov", "dez"] },
  });
  const joined = row(closed.ledger, "all");
  assert.deepEqual([joined.cents, creditOf(joined)], [cents + 1500, 1500]);
  assert.deepEqual([closed.canceled, closed.credit.left], [2, 0]);
  assert.equal(creditOf(row(closed.ledger, "nov")), 0);
});

void test("the student's situation only follows an ending when nothing else keeps them", () => {
  const input = { enrollmentId: "m1", reason: "DROPPED", status: "ACTIVE", today: TODAY } as const;
  const ended = { ...enrollment(), endedOn: TODAY, classes: [] };
  const other = { ...enrollment(), id: "m2", end: "2027-12-31", classes: [] };
  const stay = { id: "t1", classId: "c1", name: "Turma", from: "2026-01-01", to: null };
  assert.equal(statusAfterClosing({ enrollments: [ended] }, input), "DROPPED");
  assert.equal(statusAfterClosing({ enrollments: [ended, other] }, input), null);
  assert.equal(statusAfterClosing({ enrollments: [ended], otherStays: [stay] }, input), null);
  assert.equal(
    statusAfterClosing({ enrollments: [ended] }, { ...input, status: "COMPLETED" }),
    null,
  );
  assert.equal(statusAfterClosing({ enrollments: [] }, { ...input, reason: "MISTAKE" }), null);
});

void test("cancelling all forgives the rest of one paid in part, the same as choosing it", () => {
  const start = receive(ledger(), { id: "nov", on: "2026-11-10", cents: 10_000, answer: "open" });
  const input = { enrollmentId: "m1", on: "2026-11-20", coming: "keep", fee: null } as const;
  const all = closeEnrollment(start, { ...input, overdue: "cancel" }).ledger;
  const chosen = closeEnrollment(start, { ...input, overdue: ["nov"] }).ledger;
  assert.deepEqual(row(all, "nov"), row(chosen, "nov"));
  assert.ok(row(all, "nov").settled!.forgiven > 0);
  assert.equal(row(all, "nov").canceled, false);
});

void test("undoing says the situation the student goes back to", () => {
  const endings = [
    { id: "a", undone: false, before: "ACTIVE", after: "SUSPENDED" },
    { id: "b", undone: false, before: "SUSPENDED", after: "DROPPED" },
  ];
  const back = (changeId: string, now: { since: boolean; status?: string }): string | null =>
    statusAfterUndoing(endings, { changeId, status: "DROPPED", ...now });
  assert.deepEqual(
    [back("b", { since: false }), back("a", { since: false }), back("a", { since: true })],
    ["SUSPENDED", null, "ACTIVE"],
  );
  assert.deepEqual(
    [back("b", { since: false, status: "ACTIVE" }), back("other", { since: true })],
    [null, null],
  );
});

void test("a wrong record leaves and the money stays with the student", () => {
  const paid = receive(ledger(), { id: "nov", on: "2026-11-10", cents: 22_500 });
  const next = removeEnrollment(paid, { enrollmentId: "m1" });
  assert.deepEqual(
    next.charges.map(({ id, enrollmentId }) => [id, enrollmentId]),
    [["nov", null]],
  );
});

void test("postponing carries the unpaid ones and the period, never a paid one", () => {
  const paid = receive(ledger(), { id: "nov", on: "2026-11-10", cents: 22_500 });
  const moved = postpone(paid, { id: "dez", due: "2027-01-10" });
  assert.deepEqual(
    moved?.ledger.charges.map(({ due }) => due),
    ["2026-11-10", "2027-01-10", "2027-02-11", "2027-03-10"],
  );
  assert.deepEqual([moved?.count, moved?.end, moved?.endMoved], [3, "2027-03-10", true]);
  assert.equal(postpone(paid, { id: "dez", due: "2027-01-10", onlyThis: true })?.count, 1);
});

const nextFrom = (start: string): LedgerFacts => {
  const next = enrollment({ id: "m2", contractId: null, start, end: "2027-07-31" });
  return ledger({ enrollments: [enrollment(), next] });
};
void test("postponing stops the period the day before the next enrollment, never the installments", () => {
  const given = nextFrom("2027-02-20");
  const moved = postpone(given, { id: "dez", due: "2027-01-10" })!;
  assert.deepEqual([moved.end, moved.endMoved], ["2027-02-19", true]);
  assert.deepEqual(
    [row(moved.ledger, "fev").due, row(moved.ledger, "fev").enrollmentId],
    ["2027-03-10", "m1"],
  );
  const further = postpone(moved.ledger, { id: "dez", due: "2027-02-10" })!;
  assert.deepEqual([further.end, further.endMoved], ["2027-02-19", false]);
  // Back to where the installments were, the period comes back with them.
  assert.equal(postpone(further.ledger, { id: "dez", due: "2027-01-10" })!.end, "2027-02-19");
  assert.equal(postpone(further.ledger, { id: "dez", due: "2026-12-10" })!.end, "2027-02-10");
  // Beside the next one already, or running into it from before, the last day is the same.
  for (const start of ["2027-02-11", "2027-02-01"])
    assert.equal(postpone(nextFrom(start), { id: "dez", due: "2027-01-10" })!.end, "2027-02-10");
  const charges = [...given.charges, charge("mar", "2027-03-10")];
  assert.equal(stretched({ ...given, charges }, "m1").enrollments[0]!.end, "2027-02-19");
});

void test("reordering keeps the dates and moves the installment with its amount", () => {
  const rows = ledger().charges.map((item) =>
    item.id === "fev" ? { ...item, cents: 14_000 } : item,
  );
  const next = reorder(rows, { ids: rows.map(({ id }) => id), id: "fev", to: 1 });
  assert.deepEqual(
    next.map(({ id, due, cents }) => [id, due, cents]),
    [
      ["nov", "2026-11-10", 25_000],
      ["fev", "2026-12-10", 14_000],
      ["dez", "2027-01-11", 25_000],
      ["jan", "2027-02-10", 25_000],
    ],
  );
});

void test("a new plan puts each payment on the date closest to when the money came in", () => {
  const paid = receive(ledger(), { id: "dez", on: "2026-12-10", cents: 22_500 });
  const found = matchDues(paid.charges, ["2026-10-10", "2026-11-10", "2026-12-10"]);
  assert.deepEqual(
    found.map((item) => item?.id),
    [undefined, "nov", "dez"],
  );
});

void test("a new tuition skips paid installments and the ones with an amount of their own", () => {
  const start = ledger();
  start.charges[2] = { ...charge("jan", "2027-01-11"), cents: 14_000 };
  const change = { enrollment: enrollment(), monthly: 30_000 };
  const cents = (from: string | null): number[] =>
    withMonthly(start.charges, { ...change, from }).map((item) => item.cents);
  assert.deepEqual(cents(TODAY), [25_000, 25_000, 14_000, 30_000]);
  assert.deepEqual(cents(null), [30_000, 30_000, 14_000, 30_000]);
});

void test("terms from today on leave the past as it was agreed", () => {
  const next = withTerms(enrollment(), { terms: { ...NO_TERMS, lateFee: 900 }, from: TODAY });
  assert.equal(expectedOn(alone(charge("a", "2026-12-10"), next), "2026-12-20").lateFee, 500);
  assert.equal(expectedOn(alone(charge("a", "2027-01-11"), next), "2027-01-20").lateFee, 900);
  const one = withTermFrom(next, { name: "interest", cents: 100, from: "2026-12-10" });
  assert.deepEqual(
    one.rules.map(({ from, terms }) => [from, terms.lateFee, terms.interest]),
    [
      [null, 500, 250],
      ["2026-12-10", 500, 100],
      [TODAY, 900, 100],
    ],
  );
});

function recorded(
  before: RecordedLedger,
  { after, id }: { after: LedgerFacts; id: string },
): RecordedLedger {
  const change = { id, at: `${TODAY}T12:00:00Z`, text: id, undone: false };
  return {
    ...after,
    changes: [...before.changes, { ...change, ...changesBetween(before, after) }],
  };
}
void test("undo, redo and going back never lose a newer change", () => {
  const start: RecordedLedger = { ...ledger(), changes: [] };
  const paid = recorded(start, {
    after: receive(start, { id: "nov", on: "2026-11-10", cents: 22_500 }),
    id: "a",
  });
  const both = recorded(paid, {
    after: receive(paid, { id: "dez", on: "2026-12-10", cents: 22_500 }),
    id: "b",
  });
  assert.ok(sameFacts(flipChange(flipChange(both, "a"), "a"), both));
  assert.ok(sameFacts(rewindTo(both, "a").charges, start.charges));
  const again = recorded(paid, { after: withoutLastReceipt(paid, "nov"), id: "c" });
  // The first change was already changed again: there is nothing left to undo in it.
  assert.ok(sameFacts(flipChange(again, "a").charges, again.charges));
});

void test("the summary adds what is owed today, not what was agreed", () => {
  const paid = receive(ledger(), { id: "nov", on: "2026-11-10", cents: 22_500 });
  const summary = ledgerSummary(paid, TODAY);
  assert.deepEqual(
    [summary.late, summary.lateCount, summary.next?.id, summary.nextCents, summary.received],
    [25_633, 1, "jan", 22_500, 22_500],
  );
  assert.equal(summary.oldest?.id, "dez");
});

const covered = (ids: string[]): LedgerFacts => {
  const facts = receive(ledger(), { id: "nov", on: "2026-11-10", cents: 22_500 });
  const charges = facts.charges.map((charge) =>
    ids.includes(charge.id)
      ? { ...charge, credits: [{ from: "nov", cents: charge.cents }] }
      : charge,
  );
  return { ...facts, charges };
};
void test("the next one is the first that still has something to pay", () => {
  const coming = covered([]).charges.filter(({ due }) => due > TODAY);
  const first = ledgerSummary(covered([coming[0]!.id]), TODAY);
  assert.deepEqual([first.next?.id, first.allAhead], [coming[1]?.id, false]);
  const all = ledgerSummary(covered(coming.map(({ id }) => id)), TODAY);
  assert.deepEqual([all.next, all.allAhead], [null, true]);
});

const reached = (surplus: number): string[] =>
  overdueReached(ledger(), { except: "jan", on: TODAY, today: TODAY, surplus });
void test("a surplus reaches what is late, oldest first and only as far as it goes", () => {
  assert.deepEqual(reached(0), []);
  assert.deepEqual(reached(100), ["nov"]);
  assert.deepEqual(reached(90_000), ["nov", "dez"]);
});

function spread(
  facts: LedgerFacts,
  { id, ...money }: { id: string; on: string; cents: number; to: string[] },
): ReturnType<typeof withSpreadReceipt<LedgerFacts>> {
  const paid = row(facts, id);
  return withSpreadReceipt(facts, {
    charge: paid,
    id: `r-${id}`,
    on: money.on,
    cents: money.cents,
    method: "PIX",
    expected: quoteIn(facts, { id, on: money.on }),
    apart: { id: "apart", description: "" },
    withoutFees: false,
    targets: money.to.map((chargeId) => ({ chargeId, receiptId: `r-${chargeId}` })),
  });
}
void test("one payment covers two charges, each with its own discount", () => {
  const start = ledger();
  const [first] = surplusTargets(start, { except: "dez", on: "2026-12-10", surplus: 22_500 });
  // November is older, but January is worth exactly what is left.
  assert.equal(first?.charge.id, "jan");
  const { ledger: next, left } = spread(start, {
    id: "dez",
    on: "2026-12-10",
    cents: 45_000,
    to: ["jan"],
  });
  assert.equal(left, 0);
  for (const id of ["dez", "jan"]) {
    assert.equal(chargeStatus(alone(row(next, id), next.enrollments[0]), TODAY), "paid");
    assert.deepEqual(
      row(next, id).receipts.map(({ cents }) => cents),
      [22_500],
    );
  }
});

void test("the surplus of a late payment is only what goes beyond late fee and interest", () => {
  const { ledger: next, left } = spread(ledger(), {
    id: "dez",
    on: "2026-12-12",
    cents: 35_517,
    to: ["jan"],
  });
  assert.equal(left, 0);
  assert.deepEqual(
    [row(next, "dez").settled?.lateFee, row(next, "dez").settled?.interest],
    [500, 17],
  );
  assert.equal(chargeStatus(alone(row(next, "jan"), next.enrollments[0]), TODAY), "partial");
  assert.equal(row(next, "jan").receipts[0]?.cents, 10_000);
});

void test("what no charge takes is credit, and no cent disappears", () => {
  const { ledger: next, left } = spread(ledger(), {
    id: "dez",
    on: "2026-12-10",
    cents: 46_000,
    to: ["jan"],
  });
  assert.equal(left, 1000);
  assert.equal(row(next, "dez").settled?.excess, 1000);
  assert.deepEqual(row(next, "fev").credits, [{ from: "dez", cents: 1000 }]);
  const received = next.charges.flatMap(({ receipts }) => receipts.map(({ cents }) => cents));
  assert.equal(
    received.reduce((sum, cents) => sum + cents, 0),
    46_000,
  );
});

void test("more time keeps the interest so far and charges it only once", () => {
  const agreed = enrollment();
  const start = ledger({ charges: [charge("a", "2026-11-26")] });
  const facts = giveMoreTime(start, { charge: row(start, "a"), due: "2027-01-05", today: TODAY });
  const given = row(facts, "a");
  assert.deepEqual(given.extended, { on: TODAY, owed: 250, from: "2027-01-05" });
  const onTime = quoteIn(facts, { id: "a", on: "2027-01-05" });
  assert.deepEqual([onTime.late, onTime.punctual, onTime.total], [false, 0, 25_250]);
  const late = quoteIn(facts, { id: "a", on: "2027-01-08" });
  assert.deepEqual([late.lateFee, late.interest, late.total], [500, 275, 25_775]);
  const paid = receive(facts, { id: "a", on: "2027-01-05", cents: 25_250 });
  assert.equal(chargeStatus(alone(row(paid, "a"), agreed), TODAY), "paid");
  assert.equal(row(paid, "a").settled?.interest, 250);
});

void test("more time after a short payment adds the interest to what is pending", () => {
  const short = receive(ledger(), { id: "dez", on: "2026-12-16", cents: 10_550 });
  const facts = giveMoreTime(short, { charge: row(short, "dez"), due: "2027-01-05", today: TODAY });
  assert.equal(row(facts, "dez").settled?.pending, 50);
  assert.equal(quoteIn(facts, { id: "dez", on: "2027-01-05" }).total, 15_050);
  // The late fee was already paid with the first money.
  assert.equal(quoteIn(facts, { id: "dez", on: "2027-01-06" }).lateFee, 0);
});

const PLAIN = { lateFee: null, interest: null, punctuality: null, discount: null };
/** Everything the QA of the finance page found, with its own numbers. */
function reported(terms: Partial<typeof TERMS>, due: string): LedgerFacts {
  return {
    enrollments: [enrollment({ rules: [{ from: null, terms: { ...PLAIN, ...terms } }] })],
    charges: [{ ...charge("a", due), cents: 10_000 }],
  };
}
void test("a second extension after a short payment never charges the first interest again", () => {
  let facts = receive(reported({ interest: 300 }, "2026-01-01"), {
    id: "a",
    on: "2026-01-11",
    cents: 5100,
  });
  const extend = (today: string, due: string): void => {
    facts = giveMoreTime(facts, { charge: row(facts, "a"), due, today });
  };
  extend("2026-01-21", "2026-02-01");
  assert.equal(quoteIn(facts, { id: "a", on: "2026-01-21" }).total, 5050);
  assert.equal(quoteIn(facts, { id: "a", on: "2026-02-11" }).total, 5100);
  extend("2026-02-11", "2026-03-01");
  assert.equal(quoteIn(facts, { id: "a", on: "2026-02-11" }).total, 5100);
  assert.equal(row(facts, "a").settled?.pending, 100);
});

void test("a short payment with its date still ahead is not overdue, and is the next one", () => {
  const start = reported({ interest: 300 }, "2026-01-01");
  const late = receive(start, { id: "a", on: "2026-01-11", cents: 5100 });
  const given = giveMoreTime(late, {
    charge: row(late, "a"),
    due: "2026-02-01",
    today: "2026-01-21",
  });
  const summary = ledgerSummary(given, "2026-01-22");
  assert.deepEqual(
    [summary.late, summary.lateCount, summary.next?.id, summary.nextCents],
    [0, 0, "a", 5050],
  );
  const after = ledgerSummary(given, "2026-02-02");
  assert.equal(after.lateCount, 1);
});

void test("an agreement in force is quoted with its dates, its interest and its reduction", () => {
  const facts: LedgerFacts = {
    enrollments: [
      enrollment({
        rules: [{ from: null, terms: { ...PLAIN, interest: 2000, punctuality: 20_000 } }],
      }),
    ],
    charges: [
      {
        ...charge("a", "2026-02-20"),
        cents: 100_000,
        extended: { on: "2026-02-10", owed: 167, from: "2026-02-20" },
      },
    ],
    timelines: {
      [ONE]: {
        nominalCents: 100_000,
        terms: { dueDate: "2026-01-31", monthlyPct: 2, discountPct: 20 },
        payments: [],
        refunds: [],
        principalAdjustments: [],
        chargeAdjustments: [{ date: "2026-02-10", amountCents: -500, sourceId: "agreement" }],
        postedInterest: [{ date: "2026-02-10", amountCents: 667, sourceId: "agreement" }],
        suspensions: [{ date: "2026-02-10", newDueDate: "2026-02-20" }],
        grantDates: [],
      },
    },
  };
  const totals = ["2026-02-10", "2026-02-20", "2026-03-01", "2026-02-05"].map(
    (on) => quoteIn(facts, { id: "a", on }).total,
  );
  assert.deepEqual(totals, [100_167, 100_167, 100_767, 100_333]);
});

void test("interest left by a short payment is never called a late fee", () => {
  const facts = receive(reported({ interest: 200 }, "2026-01-01"), {
    id: "a",
    on: "2026-01-20",
    cents: 50,
  });
  const owed = quoteIn(facts, { id: "a", on: "2026-01-30" });
  assert.deepEqual([owed.lateFee, owed.interest, owed.total], [0, 143, 10_143]);
});

void test("the same charge named twice, settled or canceled takes nothing of the surplus", () => {
  const free = { ...reported({}, "2026-01-01"), enrollments: [] };
  const start = (patch: Partial<Charge>): LedgerFacts => ({
    ...free,
    charges: [
      { ...charge("a", "2026-01-01"), cents: 10_000, enrollmentId: null },
      { ...charge("b", "2026-02-01"), cents: 100, enrollmentId: null, ...patch },
    ],
  });
  const on = "2026-01-01";
  const twice = spread(start({}), { id: "a", on, cents: 10_200, to: ["b", "b", "a"] });
  assert.deepEqual([twice.shares.map(({ cents }) => cents), twice.left], [[100], 100]);
  const settled = {
    receipts: [{ id: "old", on, cents: 100, method: "PIX" }],
    settled: { punctual: 0, lateFee: 0, interest: 0, forgiven: 0, excess: 0, pending: 0 },
  };
  for (const patch of [{ canceled: true }, settled]) {
    const {
      left,
      shares,
      ledger: next,
    } = spread(start(patch), { id: "a", on, cents: 10_100, to: ["b"] });
    assert.deepEqual([left, shares.length], [100, 0]);
    assert.equal(row(next, "b").receipts.length, patch === settled ? 1 : 0);
  }
  const nothing = start({});
  assert.equal(spread(nothing, { id: "a", on, cents: 0, to: ["b"] }).ledger, nothing);
  assert.equal(receive(nothing, { id: "a", on, cents: 0 }), nothing);
});

void test("what is left without an enrollment is credit that another charge can take", () => {
  const facts: LedgerFacts = {
    enrollments: [],
    charges: [
      { ...charge("a", "2026-01-01"), cents: 10_000, enrollmentId: null },
      { ...charge("b", "2026-02-01"), cents: 100, enrollmentId: null, own: { punctuality: 10 } },
      { ...charge("c", "2026-03-01"), cents: 6, enrollmentId: null },
    ],
  };
  const paid = spread(facts, { id: "a", on: "2026-01-01", cents: 10_100, to: ["b"] });
  assert.equal(paid.left, 10);
  assert.deepEqual(
    freeCredits(paid.ledger).map(({ from, cents }) => [from.id, cents]),
    [["a", 10]],
  );
  const used = withFreeCredit(paid.ledger, { from: "a", to: "c", today: "2026-01-02" });
  assert.deepEqual(row(used, "c").credits, [{ from: "a", cents: 6 }]);
  assert.equal(quoteIn(used, { id: "c", on: "2026-01-02" }).total, 0);
  assert.equal(freeCredits(used)[0]?.cents, 4);
});

void test("the surplus can pay a charge of another student, which stays out of this ledger", () => {
  const start = ledger();
  const other: LedgerFacts = {
    enrollments: [],
    charges: [{ ...charge("irma", "2026-12-20"), kind: "OTHER", cents: 9000 }],
  };
  const paying = {
    id: "r",
    on: "2026-12-10",
    cents: 32_500,
    method: "PIX",
    expected: quoteIn(start, { id: "dez", on: "2026-12-10" }),
    apart: { id: "apart", description: "" },
    withoutFees: false,
    outside: [other],
  };
  const [first] = surplusTargets(start, {
    except: "dez",
    on: "2026-12-10",
    surplus: 9000,
    outside: [other],
  });
  assert.equal(first?.charge.id, "irma");
  const result = withSpreadReceipt(start, {
    charge: row(start, "dez"),
    ...paying,
    targets: [
      { chargeId: "irma", receiptId: "r2" },
      { chargeId: "irma", receiptId: "r3" },
    ],
  });
  assert.deepEqual(
    result.others.map(({ id, receipts }) => [id, receipts]),
    [["irma", [{ id: "r2", on: "2026-12-10", cents: 9000, method: "PIX" }]]],
  );
  assert.equal(result.left, 1000);
  assert.equal(
    result.ledger.charges.some(({ id }) => id === "irma"),
    false,
  );
});

void test("all the free credit a charge can use goes to it, and no more", () => {
  const start = ledger();
  const paid = {
    ...start,
    charges: start.charges.map((item) =>
      item.id === "dez"
        ? {
            ...item,
            receipts: [{ id: "r", on: "2026-12-10", cents: 32_500, method: null }],
            settled: { ...NOTHING_SETTLED, punctual: 2500, excess: 10_000 },
          }
        : item,
    ),
  };
  const { ledger: next, used } = withAllFreeCredit(paid, { to: "jan", today: TODAY });
  assert.equal(used, 10_000);
  assert.deepEqual(row(next, "jan").credits, [{ from: "dez", cents: 10_000 }]);
  assert.equal(withAllFreeCredit(next, { to: "jan", today: TODAY }).used, 0);
});

void test("credit that waits in the enrollment pays a later charge and leaves the enrollment", () => {
  const start = ledger();
  const [enrollment] = start.enrollments;
  assert.ok(enrollment);
  const paid = {
    enrollments: [{ ...enrollment, credits: [{ from: "dez", cents: 10_000 }] }],
    charges: [
      ...start.charges.map((item) =>
        item.id === "dez"
          ? {
              ...item,
              receipts: [{ id: "r", on: "2026-12-10", cents: 32_500, method: null }],
              settled: { ...NOTHING_SETTLED, punctual: 2500, excess: 10_000 },
            }
          : item,
      ),
      { ...charge("avulsa", "2027-01-05"), kind: "OTHER" as const, cents: 4000 },
    ],
  };
  const part = withAllFreeCredit(paid, { to: "avulsa", today: TODAY });
  assert.equal(part.used, 4000);
  assert.deepEqual(row(part.ledger, "avulsa").credits, [{ from: "dez", cents: 4000 }]);
  assert.deepEqual(part.ledger.enrollments[0]?.credits, [{ from: "dez", cents: 6000 }]);
  const all = withAllFreeCredit(part.ledger, { to: "jan", today: TODAY });
  assert.equal(all.used, 6000);
  assert.deepEqual(all.ledger.enrollments[0]?.credits, []);
  assert.deepEqual(freeCredits(all.ledger), []);
});

void test("a receipt all given back still happened, and its late fee is not asked for twice", () => {
  const timeline = {
    nominalCents: 10_000,
    terms: { dueDate: "2025-12-01", monthlyPct: 2, discountPct: 0 },
    payments: [{ date: "2025-12-20", amountCents: 3000, sourceId: "r" }],
    refunds: [{ date: "2025-12-26", amountCents: 3000, sourceId: "r" }],
    principalAdjustments: [],
    chargeAdjustments: [],
    postedInterest: [{ date: "2025-12-20", amountCents: 127, sourceId: "r" }],
    suspensions: [],
    grantDates: [],
  };
  const facts = { ...reported({ interest: 200 }, "2025-12-01"), timelines: { [ONE]: timeline } };
  assert.equal(quoteIn(facts, { id: "a", on: "2025-12-21" }).total, 7131);
  assert.equal(quoteIn(facts, { id: "a", on: "2025-12-30" }).total, 10_182);
  // A late fee of R$ 1 was charged with that receipt.
  const fee = { date: "2025-12-20", amountCents: 100, sourceId: "r", mark: "lateFee" as const };
  const charged = {
    ...reported({ interest: 200, lateFee: 100 }, "2025-12-01"),
    timelines: { [ONE]: { ...timeline, chargeAdjustments: [fee] } },
  };
  const owed = quoteIn(charged, { id: "a", on: "2025-12-30" });
  assert.equal(owed.suggestedFee, 0);
  assert.equal(owed.lateFee, 100);
});

void test("money given back leaves its discount on the charge, and it is not offered again", () => {
  const paid = receive(ledger({ charges: [charge("a", "2026-06-15")] }), {
    id: "a",
    on: "2026-06-08",
    cents: 22_500,
  });
  const owed = quoteIn(givenBack(paid, { chargeId: "a", on: TODAY }), { id: "a", on: TODAY });
  assert.deepEqual([owed.late, owed.punctual], [true, 0]);
  assert.equal(quoteIn(withoutLastReceipt(paid, "a"), { id: "a", on: TODAY }).punctual, 2500);
});

void test("a discount only counts from its own day, and keeps the exact rate before it", () => {
  const facts: LedgerFacts = {
    // The terms were written over the whole amount, before the discount existed.
    ...reported({ interest: 200 }, "2026-01-01"),
    timelines: {
      [ONE]: {
        nominalCents: 10_000,
        terms: { dueDate: "2026-01-01", monthlyPct: 2, discountPct: 0 },
        payments: [],
        refunds: [],
        principalAdjustments: [{ date: "2026-02-01", amountCents: -500 }],
        chargeAdjustments: [],
        postedInterest: [],
        suspensions: [],
        grantDates: [],
      },
    },
  };
  const later = {
    ...facts,
    charges: facts.charges.map((item) => ({ ...item, own: { discount: 500, interest: 200 } })),
  };
  assert.equal(quoteIn(later, { id: "a", on: "2026-01-30" }).total, 10_193);
  const fromStart = structuredClone(later);
  fromStart.timelines!["a"]!.principalAdjustments[0]!.date = "2026-01-01";
  assert.equal(quoteIn(fromStart, { id: "a", on: "2026-01-30" }).total, 9684);
});

void test("only an overdue charge going to a day ahead asks why its date changed", () => {
  const start = ledger();
  const to = (id: string, due: string): string[] =>
    askedCharges(
      { before: start, after: postpone(start, { id, due, onlyThis: true })!.ledger },
      TODAY,
    ).map((item) => item.id);
  assert.deepEqual(to("nov", "2027-01-05"), ["nov"]);
  assert.deepEqual(to("nov", "2026-12-20"), []);
  assert.deepEqual(to("jan", "2027-01-20"), []);
});

void test("more time keeps the interest and a wrong date takes it away", () => {
  const start = ledger({ charges: [charge("a", "2026-11-26")] });
  const wrong = postpone(start, { id: "a", due: "2027-01-05" })!.ledger;
  assert.equal(quoteIn(wrong, { id: "a", on: TODAY }).total, 22_500);
  const given = asMoreTime({ before: start, after: wrong }, TODAY);
  assert.equal(quoteIn(given, { id: "a", on: TODAY }).total, 25_250);
  assert.equal(row(given, "a").due, "2027-01-05");
});

void test("taking the time back brings the date and the delay of before", () => {
  const start = ledger({ charges: [charge("a", "2026-11-26")] });
  const given = giveMoreTime(start, { charge: row(start, "a"), due: "2027-01-05", today: TODAY });
  assert.equal(paidAfterTime(given, row(given, "a")), false);
  const back = takeTimeBack(given, { charge: row(given, "a"), back: "2026-11-26" });
  assert.equal(row(back, "a").extended, null);
  assert.deepEqual(quoteIn(back, { id: "a", on: TODAY }), quoteIn(start, { id: "a", on: TODAY }));
  const again = giveMoreTime(given, {
    charge: row(given, "a"),
    due: "2027-02-10",
    today: "2027-01-20",
  });
  const once = takeTimeBack(again, { charge: row(again, "a"), back: "2027-01-05" });
  assert.deepEqual(row(once, "a").extended, row(given, "a").extended);
  assert.deepEqual(
    quoteIn(once, { id: "a", on: "2027-01-20" }),
    quoteIn(given, { id: "a", on: "2027-01-20" }),
  );
  const paid = receive(given, { id: "a", on: "2027-01-05", cents: 25_250 });
  assert.equal(paidAfterTime(paid, row(paid, "a")), true);
});

void test("an installment with an agreed date stays where it is when the others move", () => {
  const start = ledger();
  const given = giveMoreTime(start, { charge: row(start, "dez"), due: "2027-01-05", today: TODAY });
  const moved = postpone(given, { id: "nov", due: "2026-12-10" })!;
  assert.equal(row(moved.ledger, "dez").due, "2027-01-05");
  assert.equal(row(moved.ledger, "jan").due, "2027-02-11");
  assert.equal(moved.count, 3);
});

const part = (facts: LedgerFacts, { on, cents }: { on: string; cents: number }): LedgerFacts =>
  receive(facts, { id: "a", on, cents, answer: "open", patch: { id: on } });
const held = (facts: LedgerFacts): number[] => row(facts, "a").receipts.map(({ cents }) => cents);
void test("money goes back from the last receipt that holds any, or from the one chosen", () => {
  const due = ledger({ charges: [charge("a", "2026-06-15")] });
  const paid = part(part(due, { on: "2026-06-08", cents: 10_000 }), {
    on: "2026-06-09",
    cents: 5000,
  });
  assert.deepEqual(held(paid), [10_000, 5000]);
  const once = givenBack(paid, { chargeId: "a", on: TODAY });
  assert.deepEqual(held(once), [10_000, 0]);
  const twice = givenBack(once, { chargeId: "a", on: TODAY });
  assert.deepEqual(held(twice), [0, 0]);
  assert.equal(givenBack(twice, { chargeId: "a", on: TODAY }), twice);
  assert.equal(quoteIn(twice, { id: "a", on: TODAY }).base, 25_000);
  const receiptId = "2026-06-08";
  const chosen = givenBack(paid, { chargeId: "a", on: TODAY, cents: 4000, receiptId });
  assert.deepEqual(held(chosen), [6000, 5000]);
  // One with nothing left has nothing to give back.
  const gone = givenBack(chosen, { chargeId: "a", on: TODAY, receiptId });
  assert.deepEqual(held(gone), [0, 5000]);
  assert.equal(givenBack(gone, { chargeId: "a", on: TODAY, receiptId }), gone);
});

const said = (rows: [string, number][]): string[] =>
  [
    ...placesOf(
      rows.map(([orderId, sequence], index) => ({ id: String(index), orderId, sequence })),
    ).values(),
  ].map(({ at, of }) => `${at} de ${of}`);
void test("an installment is known by its number in the order, whatever its date", () => {
  // Listed by date, after the first one was given time until the end.
  assert.deepEqual(
    said([
      ["contract", 2],
      ["contract", 3],
      ["contract", 1],
    ]),
    ["2 de 3", "3 de 3", "1 de 3"],
  );
  // The third was removed long ago, without numbering the rest again: never "4 de 3".
  assert.deepEqual(
    said([
      ["contract", 1],
      ["contract", 2],
      ["contract", 4],
    ]),
    ["1 de 4", "2 de 4", "4 de 4"],
  );
  // Two contracts, or a tuition apart from the contract, repeat numbers and count on their own.
  assert.deepEqual(
    said([
      ["contract", 1],
      ["other", 1],
      ["contract", 2],
    ]),
    ["1 de 2", "1 de 1", "2 de 2"],
  );
});
