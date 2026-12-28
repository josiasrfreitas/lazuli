import assert from "node:assert/strict";
import { test } from "node:test";
import { priceAfterDiscountCents } from "../src/monthly-contract.js";
import { quoteSettlement, type SettlementQuote } from "../src/payment-settlement.js";
import { settlementKnownOn, type SettlementHistory } from "../src/settlement-corrections.js";
import {
  accountOf,
  balanceOf,
  creditSource,
  expectedOn,
  giveMoreTime,
  readReceipt,
  withReceipt,
  type Account,
  type Charge,
  type LedgerFacts,
  type Settled,
} from "../src/student-ledger/index.js";

const DAY = 86_400_000;
const START = Date.parse("2025-12-01");
const dayAfter = (days: number): string =>
  new Date(START + days * DAY).toISOString().slice(0, "2025-12-01".length);
const NOTHING: Settled = {
  punctual: 0,
  lateFee: 0,
  interest: 0,
  forgiven: 0,
  excess: 0,
  pending: 0,
};

/**
 * A quick check of the page against the shared calculator, without a database. It cannot prove that
 * both ends agree: that is what student-ledger-quote.integration.test.ts does, on previewPayments.
 */

/** Always the same numbers, so a case that fails can be run again. */
function numbers(seed: number): (from: number, to: number) => number {
  let state = seed;
  return (from, to) => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return from + (state % (to - from + 1));
  };
}

type Received = { on: string; cents: number; id: string };
type Terms = { monthlyPct: number; discountPct: number; feeCents: number };
/** The books as the server keeps them: every entry comes from its own quote, never from the page. */
class Books {
  readonly history: SettlementHistory;
  settled: Settled | null = null;
  receipts: Charge["receipts"] = [];
  credits: Charge["credits"] = [];
  extended: Charge["extended"] = null;
  due = dayAfter(0);
  /** Discounts and corrections staff made on the charge itself. */
  changed = 0;
  constructor(
    readonly terms: Terms,
    nominalCents: number,
  ) {
    const { monthlyPct, discountPct } = terms;
    this.history = {
      nominalCents,
      terms: { dueDate: this.due, monthlyPct, discountPct },
      payments: [],
      refunds: [],
      principalAdjustments: [],
      chargeAdjustments: [],
      postedInterest: [],
      suspensions: [],
      grantDates: [],
    };
  }
  quote(on: string): SettlementQuote {
    return quoteSettlement(settlementKnownOn(this.history, on));
  }
  fee(on: string): number {
    const charged = this.history.chargeAdjustments.some(({ mark }) => mark === "lateFee");
    return on > this.due && !charged && this.quote(on).settlementCents > 0
      ? this.terms.feeCents
      : 0;
  }
  /** A short payment: it settles the late fee and the interest first. */
  receive({ on, cents, id }: Received): void {
    const quote = this.quote(on);
    const fee = this.fee(on);
    const owed = quote.outstandingChargesCents + fee;
    const at = { date: on, sourceId: id };
    this.history.postedInterest.push({ ...at, amountCents: quote.newInterestCents });
    if (fee > 0) this.history.chargeAdjustments.push({ ...at, amountCents: fee, mark: "lateFee" });
    this.history.payments.push({ ...at, amountCents: cents });
    const before = this.settled ?? NOTHING;
    const pendingFee =
      before.lateFee > 0 ? Math.min(owed, Math.max(0, this.terms.feeCents - before.lateFee)) : 0;
    const paidFee = Math.min(cents, fee + pendingFee);
    const interest = Math.min(cents - paidFee, owed - fee - pendingFee);
    this.settled = {
      ...before,
      lateFee: before.lateFee + paidFee,
      interest: before.interest + interest,
      pending: owed - paidFee - interest,
    };
    this.receipts = [...this.receipts, { id, on, cents, method: "PIX" }];
  }
  extend(on: string, due: string): void {
    const { newInterestCents } = this.quote(on);
    const sourceId = `agreement-${on}`;
    this.history.postedInterest.push({ date: on, amountCents: newInterestCents, sourceId });
    this.history.suspensions.push({ date: on, newDueDate: due });
    this.due = due;
    this.extended = { on, owed: (this.extended?.owed ?? 0) + newInterestCents, from: due };
    if (this.settled) this.settled.pending += newInterestCents;
  }
  refund(on: string, cents: number): void {
    const receipt = this.receipts.at(-1)!;
    this.history.refunds.push({ date: on, amountCents: cents, sourceId: receipt.id });
    // All of it back: the receipt leaves the list, and what happened stays in the timeline.
    if (cents < receipt.cents) return;
    this.receipts = this.receipts.slice(0, -1);
    this.settled = null;
  }
  adjust(on: string, cents: number): void {
    this.history.principalAdjustments.push({ date: on, amountCents: cents });
    this.changed += cents;
  }
  credit(on: string, cents: number): void {
    const from = `source-${this.credits.length}`;
    this.history.payments.push({ date: on, amountCents: cents, sourceId: creditSource(from) });
    this.credits = [...this.credits, { from, cents }];
  }
  /** What the page reads. Terms are in money there, some of them only of this charge. */
  read(own: boolean): LedgerFacts {
    const { nominalCents, terms } = this.history;
    const net = nominalCents + this.changed;
    const inMoney = {
      lateFee: this.terms.feeCents,
      interest: Math.round((net * terms.monthlyPct) / 100),
      punctuality: net - priceAfterDiscountCents(net, terms.discountPct),
      discount: Math.max(0, -this.changed),
    };
    const none = { lateFee: 7, interest: 7, punctuality: 7, discount: 7 };
    const charge: Charge = {
      id: "a",
      kind: "TUITION",
      description: "",
      enrollmentId: "m",
      due: this.due,
      cents: nominalCents + Math.max(0, this.changed),
      own: own ? inMoney : {},
      credits: this.credits,
      receipts: this.receipts,
      settled: this.settled && { ...this.settled },
      extended: this.extended,
      canceled: false,
      past: false,
    };
    return {
      charges: [charge],
      enrollments: [
        {
          id: "m",
          contractId: "m",
          classes: [],
          agreed: true,
          start: this.due,
          end: this.due,
          endedOn: null,
          monthly: net,
          former: [],
          rules: [{ from: null, terms: own ? none : inMoney }],
          risk: false,
          credits: [],
        },
      ],
      timelines: { [charge.id]: structuredClone(this.history) },
    };
  }
}

const accountIn = (ledger: LedgerFacts): Account => accountOf(ledger, ledger.charges[0]!);
/** The same short payment, registered by the page. */
function receiveOnPage(ledger: LedgerFacts, { on, cents, id }: Received): LedgerFacts {
  const expected = expectedOn(accountIn(ledger), on);
  const input = { expected, received: cents, typedFee: null, withoutFees: false };
  return withReceipt(ledger, {
    charge: ledger.charges[0]!,
    id,
    on,
    cents,
    method: "PIX",
    reading: readReceipt(input),
    answer: "open",
    expected,
    agreeFrom: null,
    apart: { id: "apart", description: "" },
  });
}
function compare(books: Books, at: { ledger: LedgerFacts; days: number[]; name: string }): number {
  const { ledger } = at;
  for (const day of at.days) {
    const on = dayAfter(day);
    const quote = books.quote(on);
    const expected = expectedOn(accountIn(ledger), on);
    const where = `${at.name}, ${on}`;
    assert.equal(expected.total, quote.settlementCents + books.fee(on), `total: ${where}`);
    assert.equal(
      expected.lateFee + expected.interest,
      quote.outstandingChargesCents + books.fee(on),
      `late fee and interest: ${where}`,
    );
    assert.equal(expected.newInterest, quote.newInterestCents, `interest to record: ${where}`);
    if (!expected.late) assert.equal(expected.punctual, quote.discountCents, `discount: ${where}`);
  }
  const end = dayAfter(Math.max(...at.days));
  assert.equal(balanceOf(accountIn(ledger)), books.quote(end).balanceCents, `books: ${at.name}`);
  return at.days.length;
}

const CASES = 600;
type Next = ReturnType<typeof numbers>;
type Seen = Record<"receipt" | "extension" | "refund" | "adjustment" | "credit", number>;
/** One fact of any kind on that day, when it is possible there. */
function happen(
  books: Books,
  { next, day, step, seen }: { next: Next; day: number; step: number; seen: Seen },
): void {
  const on = dayAfter(day);
  const { settlementCents, balanceCents } = books.quote(on);
  const kind = next(0, 5);
  if (kind <= 1 && settlementCents > 2000) {
    books.receive({ on, cents: next(1, Math.floor(settlementCents / 2)), id: `r${step}` });
    seen.receipt += 1;
  } else if (kind === 2 && balanceCents > 0 && on > books.due) {
    books.extend(on, dayAfter(day + next(1, 45)));
    seen.extension += 1;
  } else if (kind === 3 && books.receipts.length > 0 && books.history.refunds.length === 0) {
    refundSome(books, { next, on });
    seen.refund += 1;
  } else if (balanceCents > 4000) changeAmount(books, { next, on, kind, seen });
}
function refundSome(books: Books, { next, on }: { next: Next; on: string }): void {
  const whole = books.receipts.at(-1)!.cents;
  const all = books.receipts.length === 1 && next(0, 1) === 0;
  books.refund(on, all ? whole : next(1, whole - 1 || 1));
}
function changeAmount(
  books: Books,
  { next, on, kind, seen }: { next: Next; on: string; kind: number; seen: Seen },
): void {
  if (kind === 4) {
    books.adjust(on, next(-1500, 1500));
    seen.adjustment += 1;
  } else if (kind === 5) {
    books.credit(on, next(1, 1500));
    seen.credit += 1;
  }
}
/** More time given twice on the page, and the same on the server. */
function extendBoth(
  books: Books,
  { from, day, name }: { from: LedgerFacts; day: number; name: string },
): number {
  let page = from;
  let compared = 0;
  for (const [days, more] of [
    [50, 70],
    [80, 95],
  ] as const) {
    const today = dayAfter(day + days);
    const due = dayAfter(day + more);
    if (today <= books.due) continue;
    page = giveMoreTime(page, { charge: page.charges[0]!, due, today });
    books.extend(today, due);
    const after = [days, more - 1, more, more + 1, 120, 200].map((count) => day + count);
    compared += compare(books, {
      ledger: page,
      days: after,
      name: `${name}, more time until ${due}`,
    });
  }
  return compared;
}
void test("the page and the server owe the same cent, whatever happened to the charge", () => {
  let compared = 0;
  const seen = { receipt: 0, extension: 0, refund: 0, adjustment: 0, credit: 0 };
  for (let seed = 1; seed <= CASES; seed += 1) {
    const next = numbers(seed);
    const rates = [2, 1.37, 3, 0, next(1, 99_999) / 10_000];
    const books = new Books(
      {
        monthlyPct: rates[next(0, rates.length - 1)]!,
        discountPct: [0, 10, 5, 12.5][next(0, 3)]!,
        feeCents: [0, 100, 537][next(0, 2)]!,
      },
      next(8000, 120_000),
    );
    const own = next(0, 1) === 1;
    let day = next(-10, 25);
    for (let step = next(0, 5); step > 0; step -= 1, day += next(1, 40)) {
      happen(books, { next, day, step, seen });
    }
    const name = `case ${seed}`;
    const later = [0, 1, 15, 30, 60, 180, 365].map((days) => day + days);
    compared += compare(books, {
      ledger: books.read(own),
      days: [day - 200, day - 45, day - 20, day - 5, ...later],
      name,
    });
    // The page goes on by itself; the server records the same and has to end the same.
    const first = dayAfter(day);
    let page = books.read(own);
    if (books.quote(first).settlementCents < 3000 || books.history.refunds.length > 0) continue;
    const cents = next(1, 2500);
    page = receiveOnPage(page, { on: first, cents, id: "new" });
    books.receive({ on: first, cents, id: "new" });
    compared += compare(books, {
      ledger: page,
      days: later,
      name: `${name}, received on the page`,
    });
    compared += extendBoth(books, { from: page, day, name });
    // Reading it again finds what the page had by itself.
    compared += compare(books, {
      ledger: books.read(own),
      days: [96, 120, 200].map((count) => day + count),
      name: `${name}, read again`,
    });
  }
  assert.ok(compared > 5000, `only ${compared} compared`);
  for (const [kind, count] of Object.entries(seen)) assert.ok(count > 50, `${kind}: ${count}`);
});
