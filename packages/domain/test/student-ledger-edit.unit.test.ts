import assert from "node:assert/strict";
import { test } from "node:test";
import {
  accountOf,
  editCharge,
  editMany,
  expectedOn,
  forgiveCharges,
  shiftTuition,
  takeTimeBack,
  type Charge,
  type LedgerFacts,
} from "../src/student-ledger/index.js";

const TODAY = "2026-12-26";
const TERMS = { lateFee: 500, interest: 250, punctuality: null, discount: null };

const charge = (id: string, due: string, patch: Partial<Charge> = {}): Charge => ({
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
});
const paid = { receipts: [{ id: "r", on: "2026-12-20", cents: 25_000, method: null }] };
function ledger(charges: Charge[], end = "2027-04-30"): LedgerFacts {
  return {
    charges,
    enrollments: [
      {
        id: "m1",
        contractId: "m1",
        classes: [],
        agreed: true,
        start: "2026-12-01",
        end,
        endedOn: null,
        monthly: 25_000,
        former: [],
        rules: [{ from: null, terms: TERMS }],
        risk: false,
        credits: [],
      },
    ],
  };
}
const MONTH_ENDS = ["2026-12-31", "2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"];
const ids = MONTH_ENDS.map((_due, index) => `c${index}`);
const monthEnds = (): LedgerFacts =>
  ledger(MONTH_ENDS.map((due, index) => charge(`c${index}`, due, index === 0 ? paid : {})));
const dues = ({ charges }: LedgerFacts): string[] => charges.map(({ due }) => due);
const endOf = ({ enrollments }: LedgerFacts): string => enrollments[0]!.end;

const LATER = ["2026-12-31", "2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31"];

void test("a due date takes the next ones along, on the day they had, and never a paid one", () => {
  const start = monthEnds();
  const change = { id: "c1", fields: { due: "2027-02-28" }, today: TODAY };
  const wide = editCharge(start, { ...change, reach: "next" });
  assert.deepEqual(dues(wide.ledger), LATER);
  assert.deepEqual([wide.count, endOf(wide.ledger)], [4, "2027-05-31"]);
  const back = editCharge(wide.ledger, {
    id: "c1",
    fields: { due: "2027-01-31" },
    reach: "next",
    today: TODAY,
  });
  assert.deepEqual([dues(back.ledger), endOf(back.ledger)], [MONTH_ENDS, "2027-04-30"]);
  const alone = editCharge(start, change);
  assert.deepEqual(dues(alone.ledger), MONTH_ENDS.with(1, "2027-02-28"));
  assert.equal(endOf(alone.ledger), "2027-04-30");
  const day = editCharge(start, { ...change, fields: { due: "2027-02-10" }, reach: "next" });
  assert.deepEqual(dues(day.ledger).slice(1), [
    "2027-02-10",
    "2027-03-10",
    "2027-04-10",
    "2027-05-10",
  ]);
});

void test("the chosen ones, or all that are open, go forward and back to where they were", () => {
  for (const shift of [
    (from: LedgerFacts, months: number) =>
      editMany(from, { ids, deed: { do: "months", months }, today: TODAY }),
    (from: LedgerFacts, months: number) =>
      shiftTuition(from, { enrollmentId: "m1", months, today: TODAY })!,
  ]) {
    const later = shift(monthEnds(), 1).ledger;
    assert.deepEqual([dues(later), endOf(later)], [LATER, "2027-05-31"]);
    const back = shift(later, -1).ledger;
    assert.deepEqual([dues(back), endOf(back)], [MONTH_ENDS, "2027-04-30"]);
  }
  const some = editMany(monthEnds(), {
    ids: ["c0", "c2"],
    deed: { do: "months", months: 1 },
    today: TODAY,
  });
  assert.deepEqual(
    some.kept.map(({ id }) => id),
    ["c0"],
  );
  assert.deepEqual(dues(some.ledger), MONTH_ENDS.with(2, "2027-03-31"));
  assert.equal(endOf(some.ledger), "2027-04-30");
});

void test("an open enrollment says how many move, and one with nothing open says so", () => {
  const moved = shiftTuition(monthEnds(), { enrollmentId: "m1", months: 2, today: TODAY });
  const { ledger: _ledger, ...told } = moved!.moved!;
  assert.deepEqual(told, {
    count: 4,
    from: "2027-01-31",
    to: "2027-03-31",
    end: "2027-06-30",
    endMoved: true,
  });
  const none = ledger([charge("a", "2026-12-31", paid)]);
  assert.equal(shiftTuition(none, { enrollmentId: "m1", months: 1, today: TODAY }), null);
});

void test("the 28th of a sequence of the 28th stays, whatever one odd date says", () => {
  const start = ledger(
    ["2027-01-28", "2027-02-28", "2027-03-28", "2027-05-31"].map((due) => charge(due, due)),
  );
  const { ledger: next } = shiftTuition(start, { enrollmentId: "m1", months: 1, today: TODAY })!;
  assert.deepEqual(dues(next), ["2027-02-28", "2027-03-28", "2027-04-28", "2027-06-30"]);
});

void test("a period that goes past the last installment keeps the same distance from it", () => {
  const start = ledger([charge("a", "2027-01-10"), charge("b", "2027-02-10")], "2027-06-30");
  const later = shiftTuition(start, { enrollmentId: "m1", months: 1, today: TODAY })!.ledger;
  assert.equal(endOf(later), "2027-07-31");
  const back = shiftTuition(later, { enrollmentId: "m1", months: -1, today: TODAY })!.ledger;
  assert.equal(endOf(back), "2027-06-30");
});

void test("overdue ones that go ahead ask why, and the date being wrong leaves no interest", () => {
  const start = ledger([charge("a", "2026-11-26"), charge("b", "2027-01-26")]);
  const input = { enrollmentId: "m1", months: 2, today: TODAY };
  const more = shiftTuition(start, input)!;
  assert.deepEqual(
    more.asked.map(({ id }) => id),
    ["a"],
  );
  const owed = ({ charges, ...rest }: LedgerFacts): number =>
    expectedOn(accountOf({ charges, ...rest }, charges[0]!), "2027-01-26").total;
  assert.equal(owed(more.ledger), 25_250);
  assert.equal(owed(shiftTuition(start, { ...input, reading: "wrong" })!.ledger), 25_000);
});

void test("what is given up of the delay comes back when it is taken back", () => {
  const start = ledger([charge("a", "2026-11-26")]);
  const quote = (facts: LedgerFacts): number =>
    expectedOn(accountOf(facts, facts.charges[0]!), TODAY).interest;
  assert.equal(quote(start), 250);
  const given = forgiveCharges(start, start.charges[0]!, { cents: 100, today: TODAY });
  assert.deepEqual([quote(given), given.charges[0]!.extended?.forgiven], [150, 100]);
  assert.equal(quote(takeTimeBack(given, given.charges[0]!, "2026-11-26")), 250);
});
