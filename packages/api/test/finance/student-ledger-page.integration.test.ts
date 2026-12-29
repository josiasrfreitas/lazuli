import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import {
  accountOf,
  readReceipt,
  receivableOn,
  withAllFreeCredit,
  withReceipt,
  withSpreadReceipt,
  withoutLastReceipt,
  type LedgerFacts,
  type ReceiptAnswer,
} from "@lazuli/domain/student-ledger";
import { ledgerPage, type LedgerPage } from "../support/ledger-scenario.js";
import { scenario } from "../support/restructure-scenario.js";

/** What the finance page sends for each way of receiving, saved without a cent of difference. */
const TODAY = "2026-01-30";
void after(() => db.$disconnect());

type Wanted = Parameters<LedgerPage["save"]>[0];
const written = ({ enrollments, charges }: LedgerFacts): Wanted => ({
  enrollments,
  charges: charges.map((row) => ({ ...row, extended: row.extended ?? null })),
});
type Money = { id: string; on: string; cents?: number; answer?: ReceiptAnswer; as?: string };
function received({ ledger: from }: LedgerPage, money: Money): Wanted {
  const { id, on, cents, answer, as = on } = money;
  const charge = from.charges.find((row) => row.id === id)!;
  const { expected, refusal } = receivableOn(accountOf(from, charge), as);
  assert.equal(refusal, null);
  const amount = cents ?? expected.total;
  const input = { expected, received: amount, typedFee: null, withoutFees: answer === "next" };
  const reading = readReceipt(input);
  const next = withReceipt<LedgerFacts>(from, {
    charge,
    id: randomUUID(),
    on,
    cents: amount,
    method: "PIX",
    reading,
    expected,
    answer: answer ?? reading.answers[0] ?? null,
    agreeFrom: null,
    apart: { id: randomUUID(), description: "Multa e juros" },
  });
  assert.notEqual(next, from);
  return written(next);
}
const facts = ({ enrollments, charges }: LedgerFacts): LedgerFacts => ({ enrollments, charges });

const DAYS = ["2026-01-02", "2026-01-12", "2026-01-26"];
for (const interestPct of [2, 1.37, 9.8765])
  void test(`money dated before another receipt settles the charge at ${interestPct}%`, async () => {
    const lines: [string, number][] = DAYS.flatMap((_day, index) => [
      ["2025-12-15", 31_357 + index],
      ["2025-12-15", 25_000 + index * 13],
    ]);
    const term: [string, string] = ["2025-12-01", "2026-12-31"];
    await scenario({ lines, interestPct, discountPct: 10, term }, async (scene) => {
      const page = await ledgerPage(scene);
      for (const [index, on] of DAYS.entries()) {
        const [whole, part] = scene.ids.slice(index * 2) as [string, string];
        await page.save(received(page, { id: whole, on: "2026-01-28", cents: 9_999 }));
        const before = facts(page.ledger);
        await page.save(received(page, { id: whole, on }));
        assert.equal(page.ledger.balances[whole], 0, on);
        await page.revert(page.ledger.changes.at(-1)!.id);
        assert.deepEqual(facts(page.ledger), before);
        await page.save(received(page, { id: part, on: "2026-01-28", cents: 5_000 }));
        await page.save(received(page, { id: part, on, cents: 3_333, answer: "open" }));
        assert.equal(page.charge(part).receipts.length, 2);
      }
    });
  });

void test("the last receipt goes back alone, and credit pays part of another charge", async () => {
  const lines: [string, number][] = [
    ["2025-12-31", 30_000],
    ["2026-01-31", 30_000],
    ["2026-02-28", 30_000],
  ];
  const term: [string, string] = ["2025-12-01", "2026-12-31"];
  await scenario({ lines, interestPct: 2, discountPct: 10, term }, async (scene) => {
    const page = await ledgerPage(scene);
    const [late, soon, last] = scene.ids as [string, string, string];
    await page.save(received(page, { id: late, on: "2026-01-10", cents: 10_000 }));
    const once = page.charge(late);
    await page.save(received(page, { id: late, on: TODAY }));
    await page.save(written(withoutLastReceipt(page.ledger, late)));
    assert.deepEqual(page.charge(late), once);
    await page.save(received(page, { id: soon, on: TODAY, cents: 35_000, answer: "keep" }));
    const credited = withAllFreeCredit<LedgerFacts>(page.ledger, { to: last, today: TODAY });
    assert.equal(credited.used, 5_000);
    await page.save(written(credited.ledger));
    await page.save(received(page, { id: last, on: TODAY }));
    assert.equal(page.ledger.balances[last], 0);
  });
});

void test("credit left with the enrollment pays charges in part and whole, and comes back undone", async () => {
  const lines: [string, number][] = [
    ["2025-12-31", 2000],
    ["2025-12-31", 30_000],
    ["2026-01-31", 30_000],
  ];
  const term: [string, string] = ["2025-12-01", "2026-12-31"];
  await scenario({ lines, term }, async (scene) => {
    const page = await ledgerPage(scene);
    const [small, big, soon] = scene.ids as [string, string, string];
    const held = (): number[] =>
      page.ledger.enrollments.flatMap(({ credits }) => credits.map(({ cents }) => cents));
    await page.save(received(page, { id: soon, on: TODAY, cents: 35_000, answer: "next" }));
    assert.deepEqual(held(), [5000]);
    const before = facts(page.ledger);
    for (const [to, used, left] of [
      [small, 2000, [3000]],
      [big, 3000, []],
    ] as const) {
      const credited = withAllFreeCredit<LedgerFacts>(page.ledger, { to, today: TODAY });
      assert.equal(credited.used, used);
      await page.save(written(credited.ledger));
      assert.deepEqual(held(), left);
    }
    assert.equal(page.ledger.balances[small], 0);
    await page.save(received(page, { id: big, on: TODAY }));
    assert.equal(page.ledger.balances[big], 0);
    for (let step = 0; step < 3; step++)
      await page.revert(page.ledger.changes.findLast(({ undone }) => !undone)!.id);
    assert.deepEqual(facts(page.ledger), before);
  });
});

void test("a weekend payment counts as on time while it keeps its real day", async () => {
  const lines: [string, number][] = [["2026-01-24", 30_000]];
  const term: [string, string] = ["2025-12-01", "2026-12-31"];
  await scenario({ lines, interestPct: 2, discountPct: 10, term }, async (scene) => {
    const page = await ledgerPage(scene);
    const [id] = scene.ids as [string];
    await page.save(received(page, { id, on: "2026-01-27", as: "2026-01-24" }));
    const { receipts, settled } = page.charge(id);
    assert.deepEqual([receipts[0]?.on, receipts[0]?.cents], ["2026-01-27", 27_000]);
    assert.deepEqual([settled?.punctual, settled?.interest], [3000, 0]);
    assert.equal(page.ledger.balances[id], 0);
  });
});

void test("surplus on an older charge pays the next ones, each at its own price", async () => {
  const lines: [string, number][] = [
    ["2025-11-30", 28_333],
    ["2025-12-31", 28_333],
    ["2026-01-31", 28_333],
  ];
  const term: [string, string] = ["2025-11-01", "2026-12-31"];
  await scenario({ lines, interestPct: 1.37, discountPct: 10, term }, async (scene) => {
    const page = await ledgerPage(scene);
    const [first, second, third] = scene.ids as [string, string, string];
    await page.save(received(page, { id: second, on: "2026-01-20", cents: 5_000 }));
    const on = "2026-01-15";
    const charge = page.charge(first);
    const { expected } = receivableOn(accountOf(page.ledger, charge), on);
    const spread = withSpreadReceipt<LedgerFacts>(page.ledger, {
      charge,
      id: randomUUID(),
      on,
      cents: expected.total + 40_000,
      method: "PIX",
      expected,
      withoutFees: false,
      apart: { id: randomUUID(), description: "" },
      targets: [second, third].map((chargeId) => ({ chargeId, receiptId: randomUUID() })),
    });
    assert.equal(spread.shares.length, 2);
    await page.save(written(spread.ledger));
    assert.deepEqual([page.ledger.balances[first], page.ledger.balances[second]], [0, 0]);
  });
});

void test("an amount between the price and the one agreed is saved as it was answered", async () => {
  const lines: [string, number][] = [
    ["2025-12-31", 25_000],
    ["2026-01-31", 25_000],
    ["2026-02-28", 25_000],
    ["2026-03-31", 25_000],
  ];
  const term: [string, string] = ["2025-12-01", "2026-12-31"];
  await scenario({ lines, interestPct: 3, discountPct: 32, term }, async (scene) => {
    const page = await ledgerPage(scene);
    const [lower, credit, , last] = scene.ids as [string, string, string, string];
    const on = "2025-12-20";
    const untouched = page.charge(last);
    await page.save(received(page, { id: lower, on, cents: 19_000, answer: "lower" }));
    const paid = page.charge(lower);
    assert.deepEqual([paid.settled?.punctual, paid.settled?.excess], [6_000, 0]);
    assert.equal(page.ledger.balances[lower], 0);
    await page.save(received(page, { id: credit, on, cents: 19_000, answer: "next" }));
    const kept = page.charge(credit);
    assert.deepEqual([kept.settled?.punctual, kept.settled?.excess], [8_000, 2_000]);
    assert.equal(page.ledger.balances[credit], 0);
    const credits = page.ledger.charges.flatMap((row) => row.credits);
    assert.deepEqual(credits, [{ from: credit, cents: 2_000 }]);
    assert.deepEqual(page.charge(last), untouched);
    const change = page.ledger.changes.at(-1)!.id;
    await page.revert(change);
    assert.deepEqual(page.charge(credit).receipts, []);
    assert.deepEqual(page.charge(lower), paid);
  });
});
