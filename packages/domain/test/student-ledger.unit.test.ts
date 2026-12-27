import assert from "node:assert/strict";
import { test } from "node:test";
import {
  NO_TERMS,
  chargeStatus,
  changesBetween,
  closeEnrollment,
  creditOf,
  expectedOn,
  flipChange,
  giveMoreTime,
  isWeekendDelay,
  ledgerSummary,
  matchDues,
  postpone,
  readReceipt,
  remainingOf,
  removeEnrollment,
  reorder,
  rewindTo,
  sameFacts,
  surplusTargets,
  termsAt,
  withMonthly,
  withReceipt,
  withSpreadReceipt,
  withTermFrom,
  withTerms,
  withoutReceipts,
  type Charge,
  type LedgerEnrollment,
  type LedgerFacts,
  type NewReceipt,
  type ReceiptAnswer,
  type RecordedLedger,
} from "../src/student-ledger/index.js";

const TODAY = "2026-12-26";
const TERMS = { lateFee: 500, interest: 250, punctuality: 2500, discount: null };

function charge(id: string, due: string, patch: Partial<Charge> = {}): Charge {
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
    ...patch,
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
const row = ({ charges }: LedgerFacts, id: string): Charge => {
  const found = charges.find((item) => item.id === id);
  assert.ok(found);
  return found;
};
function receive(
  facts: LedgerFacts,
  id: string,
  money: { on: string; cents: number; answer?: ReceiptAnswer; withoutFees?: boolean },
  patch: Partial<NewReceipt> = {},
): LedgerFacts {
  const paid = row(facts, id);
  const expected = expectedOn(paid, facts.enrollments[0], money.on);
  const reading = readReceipt({
    expected,
    received: money.cents,
    typedFee: null,
    withoutFees: money.withoutFees ?? false,
  });
  return withReceipt(facts, paid, {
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
  const expected = expectedOn(charge("a", "2026-12-10"), enrollment(), "2026-12-12");
  assert.deepEqual([expected.lateFee, expected.interest, expected.total], [500, 17, 25_517]);
});

void test("fees need an agreement, even for a charge written after the fact", () => {
  const written = charge("a", "2026-12-10", { past: true });
  assert.equal(expectedOn(written, enrollment(), "2026-12-12").total, 25_517);
  assert.equal(expectedOn({ ...written, enrollmentId: null }, undefined, TODAY).total, 25_000);
});

void test("fees agreed with a payment reach what is still to come, or the overdue ones too", () => {
  const paid = { on: "2026-12-16", cents: 26_000 };
  const ahead = receive(ledger(), "nov", paid, { agreeFrom: TODAY }).enrollments[0];
  assert.ok(ahead);
  assert.equal(termsAt(ahead, "2026-12-10").lateFee, 500);
  assert.notEqual(termsAt(ahead, "2027-01-11").lateFee, 500);
  const all = receive(ledger(), "nov", paid, { agreeFrom: "2026-12-10" }).enrollments[0];
  assert.ok(all);
  assert.notEqual(termsAt(all, "2026-12-10").lateFee, 500);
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
  const next = receive(ledger(), "dez", { on: "2026-12-10", cents: 10_000 });
  assert.equal(remainingOf(row(next, "dez"), next.enrollments[0]), 12_500);
  assert.equal(chargeStatus(row(next, "dez"), next.enrollments[0], TODAY), "partial");
  // From the due date on, 16 days over the half that is still open, plus the late fee.
  const owed = expectedOn(row(next, "dez"), next.enrollments[0], TODAY);
  assert.deepEqual([owed.base, owed.lateFee, owed.interest], [12_500, 500, 67]);
});

void test("a late short payment settles fees first, and interest goes on over the rest", () => {
  const next = receive(ledger(), "dez", { on: "2026-12-16", cents: 10_550 });
  assert.deepEqual(row(next, "dez").settled, {
    punctual: 0,
    lateFee: 500,
    interest: 50,
    forgiven: 0,
    excess: 0,
    pending: 0,
  });
  assert.equal(remainingOf(row(next, "dez"), next.enrollments[0]), 15_000);
  const owed = expectedOn(row(next, "dez"), next.enrollments[0], TODAY);
  assert.deepEqual([owed.days, owed.lateFee, owed.interest, owed.total], [10, 0, 50, 15_050]);
});

void test("a fixed discount does not shrink the interest of what a short payment left", () => {
  const terms = { lateFee: null, interest: 600, punctuality: null, discount: 5000 };
  const agreed = enrollment({ rules: [{ from: null, terms }] });
  const whole = charge("a", "2026-11-10", { cents: 30_000 });
  assert.equal(expectedOn(whole, agreed, "2026-12-10").interest, 600);
  const receipts = [{ id: "r", on: "2026-11-10", cents: 100, method: "PIX" }];
  const short = expectedOn({ ...whole, receipts }, agreed, "2026-12-10");
  assert.deepEqual([short.base, short.interest], [24_900, 598]);
});

void test("fees that a payment did not reach are still owed", () => {
  const next = receive(ledger(), "dez", { on: "2026-12-16", cents: 200 });
  assert.equal(row(next, "dez").settled?.pending, 350);
  const again = expectedOn(row(next, "dez"), next.enrollments[0], "2026-12-16");
  assert.deepEqual([again.base, again.lateFee, again.total], [25_000, 350, 25_350]);
  const done = receive(next, "dez", { on: "2026-12-16", cents: 25_350 });
  assert.equal(chargeStatus(row(done, "dez"), done.enrollments[0], TODAY), "paid");
});

void test("forgiving a short payment closes the charge", () => {
  const next = receive(ledger(), "dez", { on: "2026-12-16", cents: 21_000, answer: "forgive" });
  assert.equal(chargeStatus(row(next, "dez"), next.enrollments[0], TODAY), "paid");
  assert.equal(row(next, "dez").settled?.forgiven, 4000);
});

void test("choosing no fees never splits what is above into late fee and interest", () => {
  const expected = expectedOn(charge("a", "2026-12-10"), enrollment(), "2026-12-14");
  const input = { expected, received: 26_500, typedFee: null };
  assert.deepEqual(readReceipt({ ...input, withoutFees: false }).answers[0], "fee");
  const reading = readReceipt({ ...input, withoutFees: true });
  assert.equal(reading.ask, true);
  assert.equal(reading.answers[0], "next");
  const next = receive(ledger(), "dez", {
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
  const paid = receive(ledger(), "dez", { on: "2026-12-10", cents: 26_500, answer: "next" });
  assert.equal(creditOf(row(paid, "jan")), 1500);
  assert.ok(sameFacts(withoutReceipts(paid, "dez"), ledger()));
});

void test("credit without a next installment stays with the enrollment", () => {
  const paid = receive(ledger(), "fev", { on: "2027-02-10", cents: 26_500, answer: "next" });
  assert.deepEqual(paid.enrollments[0]?.credits, [{ from: "fev", cents: 1500 }]);
});

void test("closing takes the credit of a cancelled installment off the overdue one", () => {
  const paid = receive(ledger(), "nov", { on: "2026-11-10", cents: 26_500, answer: "next" });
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
  assert.equal(expectedOn(row(kept.ledger, "dez"), enrollment(), "2026-12-10").base, 23_500);
  const all = closeEnrollment(moved, { ...closing, overdue: "cancel" });
  assert.equal(all.credit.left, 1500);
  assert.deepEqual(all.ledger.enrollments[0]?.credits, [{ from: "nov", cents: 1500 }]);
});

void test("the fee for leaving can take the credit", () => {
  const start = ledger({
    charges: [charge("jan", "2027-01-11", { credits: [{ from: "x", cents: 1500 }] })],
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

void test("a wrong record leaves and the money stays with the student", () => {
  const paid = receive(ledger(), "nov", { on: "2026-11-10", cents: 22_500 });
  const next = removeEnrollment(paid, "m1");
  assert.deepEqual(
    next.charges.map(({ id, enrollmentId }) => [id, enrollmentId]),
    [["nov", null]],
  );
});

void test("postponing carries the unpaid ones and the period, never a paid one", () => {
  const paid = receive(ledger(), "nov", { on: "2026-11-10", cents: 22_500 });
  const moved = postpone(paid, { id: "dez", due: "2027-01-10" });
  assert.deepEqual(
    moved?.ledger.charges.map(({ due }) => due),
    ["2026-11-10", "2027-01-10", "2027-02-11", "2027-03-10"],
  );
  assert.deepEqual([moved?.count, moved?.end, moved?.endMoved], [3, "2027-03-10", true]);
  assert.equal(postpone(paid, { id: "dez", due: "2027-01-10", onlyThis: true })?.count, 1);
});

void test("reordering keeps the dates and moves the installment with its amount", () => {
  const rows = ledger().charges.map((item) =>
    item.id === "fev" ? { ...item, cents: 14_000 } : item,
  );
  const next = reorder(
    rows,
    rows.map(({ id }) => id),
    { id: "fev", to: 1 },
  );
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
  const paid = receive(ledger(), "dez", { on: "2026-12-10", cents: 22_500 });
  const found = matchDues(paid.charges, ["2026-10-10", "2026-11-10", "2026-12-10"]);
  assert.deepEqual(
    found.map((item) => item?.id),
    [undefined, "nov", "dez"],
  );
});

void test("a new tuition skips paid installments and the ones with an amount of their own", () => {
  const start = ledger();
  start.charges[2] = charge("jan", "2027-01-11", { cents: 14_000 });
  const change = { enrollment: enrollment(), monthly: 30_000 };
  const cents = (from: string | null): number[] =>
    withMonthly(start.charges, { ...change, from }).map((item) => item.cents);
  assert.deepEqual(cents(TODAY), [25_000, 25_000, 14_000, 30_000]);
  assert.deepEqual(cents(null), [30_000, 30_000, 14_000, 30_000]);
});

void test("terms from today on leave the past as it was agreed", () => {
  const next = withTerms(enrollment(), { ...NO_TERMS, lateFee: 900 }, TODAY);
  assert.equal(expectedOn(charge("a", "2026-12-10"), next, "2026-12-20").lateFee, 500);
  assert.equal(expectedOn(charge("a", "2027-01-11"), next, "2027-01-20").lateFee, 900);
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

function recorded(before: RecordedLedger, after: LedgerFacts, id: string): RecordedLedger {
  const change = { id, at: `${TODAY}T12:00:00Z`, text: id, undone: false };
  return {
    ...after,
    changes: [...before.changes, { ...change, ...changesBetween(before, after) }],
  };
}
void test("undo, redo and going back never lose a newer change", () => {
  const start: RecordedLedger = { ...ledger(), changes: [] };
  const paid = recorded(start, receive(start, "nov", { on: "2026-11-10", cents: 22_500 }), "a");
  const both = recorded(paid, receive(paid, "dez", { on: "2026-12-10", cents: 22_500 }), "b");
  assert.ok(sameFacts(flipChange(flipChange(both, "a"), "a"), both));
  assert.ok(sameFacts(rewindTo(both, "a").charges, start.charges));
  const again = recorded(paid, withoutReceipts(paid, "nov"), "c");
  // The first change was already changed again: there is nothing left to undo in it.
  assert.ok(sameFacts(flipChange(again, "a").charges, again.charges));
});

void test("the summary adds what is owed today, not what was agreed", () => {
  const paid = receive(ledger(), "nov", { on: "2026-11-10", cents: 22_500 });
  const summary = ledgerSummary(paid, TODAY);
  assert.deepEqual(
    [summary.late, summary.lateCount, summary.next?.id, summary.nextCents, summary.received],
    [25_633, 1, "jan", 22_500, 22_500],
  );
  assert.equal(summary.oldest?.id, "dez");
});

function spread(
  facts: LedgerFacts,
  id: string,
  money: { on: string; cents: number; to: string[] },
): ReturnType<typeof withSpreadReceipt<LedgerFacts>> {
  const paid = row(facts, id);
  return withSpreadReceipt(facts, paid, {
    id: `r-${id}`,
    on: money.on,
    cents: money.cents,
    method: "PIX",
    expected: expectedOn(paid, facts.enrollments[0], money.on),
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
  const { ledger: next, left } = spread(start, "dez", {
    on: "2026-12-10",
    cents: 45_000,
    to: ["jan"],
  });
  assert.equal(left, 0);
  for (const id of ["dez", "jan"]) {
    assert.equal(chargeStatus(row(next, id), next.enrollments[0], TODAY), "paid");
    assert.deepEqual(
      row(next, id).receipts.map(({ cents }) => cents),
      [22_500],
    );
  }
});

void test("the surplus of a late payment is only what goes beyond late fee and interest", () => {
  const { ledger: next, left } = spread(ledger(), "dez", {
    on: "2026-12-12",
    cents: 35_517,
    to: ["jan"],
  });
  assert.equal(left, 0);
  assert.deepEqual(
    [row(next, "dez").settled?.lateFee, row(next, "dez").settled?.interest],
    [500, 17],
  );
  assert.equal(chargeStatus(row(next, "jan"), next.enrollments[0], TODAY), "partial");
  assert.equal(row(next, "jan").receipts[0]?.cents, 10_000);
});

void test("what no charge takes is credit, and no cent disappears", () => {
  const { ledger: next, left } = spread(ledger(), "dez", {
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
  const given = giveMoreTime(charge("a", "2026-11-26"), agreed, {
    due: "2027-01-05",
    today: TODAY,
  });
  assert.deepEqual(given.extended, { on: TODAY, owed: 250, from: "2027-01-05" });
  const onTime = expectedOn(given, agreed, "2027-01-05");
  assert.deepEqual([onTime.late, onTime.punctual, onTime.total], [false, 0, 25_250]);
  const late = expectedOn(given, agreed, "2027-01-08");
  assert.deepEqual([late.lateFee, late.interest, late.total], [500, 275, 25_775]);
  const paid = receive(ledger({ charges: [given] }), "a", { on: "2027-01-05", cents: 25_250 });
  assert.equal(chargeStatus(row(paid, "a"), agreed, TODAY), "paid");
  assert.equal(row(paid, "a").settled?.interest, 250);
});

void test("more time after a short payment adds the interest to what is pending", () => {
  const short = receive(ledger(), "dez", { on: "2026-12-16", cents: 10_550 });
  const given = giveMoreTime(row(short, "dez"), short.enrollments[0], {
    due: "2027-01-05",
    today: TODAY,
  });
  assert.equal(given.settled?.pending, 50);
  assert.equal(expectedOn(given, short.enrollments[0], "2027-01-05").total, 15_050);
  // The late fee was already paid with the first money.
  assert.equal(expectedOn(given, short.enrollments[0], "2027-01-06").lateFee, 0);
});
