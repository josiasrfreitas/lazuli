import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { db } from "@lazuli/db";
import type { ManualCharges } from "@lazuli/validators";
import { finance } from "../../src/finance/index.js";
import { ADMIN } from "../support/finance-test-support.js";
import {
  cancel,
  cleanPaymentLedger,
  negotiate,
  pay,
  recordedBalance,
  refund,
  settlementOn,
  undo,
  type Item,
} from "../support/payment-ledger.js";
import { paymentFixture } from "../support/payment-operation.js";

const PREFIX = "Undo with receipts ";
type Receipt = {
  date: string;
  amountCents?: number;
  charges?: ManualCharges;
  refund?: { date: string; amountCents: number };
};
type Entry = Awaited<ReturnType<typeof pay>>;
type Options = Awaited<ReturnType<ReturnType<typeof finance>["treatmentUndoOptions"]>>;

void after(async () => {
  await cleanPaymentLedger(PREFIX);
  await db.$disconnect();
});

const optionsOf = (item: Item): Promise<Options> =>
  finance(db, ADMIN.id).treatmentUndoOptions(item.installmentId);

async function receive(item: Item, receipts: Receipt[]): Promise<Entry[]> {
  const entries: Entry[] = [];
  for (const { refund: returned, ...receipt } of receipts) {
    const entry = await pay(item, receipt);
    entries.push(entry);
    if (returned) await refund(entry, returned);
  }
  return entries;
}

/** A waiver is a discount too, but only of the charges. */
function kindOf(row: {
  type: string;
  chargeOnly: boolean;
}): "discount" | "lateFee" | "interestAndWaivers" {
  if (row.type === "LATE_FEE") return "lateFee";
  return row.type === "DISCOUNT" && !row.chargeOnly ? "discount" : "interestAndWaivers";
}

/** What is owed on the books and on later dates, and every charge that stands by kind. */
async function outcomeOf(item: Item): Promise<Record<string, number | Date | null | undefined>> {
  const entries = await db.installmentAdjustment.findMany({
    where: { installmentId: item.installmentId },
    select: { type: true, chargeOnly: true, amountCents: true },
  });
  const sumOf = (kind: "discount" | "lateFee" | "interestAndWaivers"): number =>
    entries.filter((row) => kindOf(row) === kind).reduce((sum, row) => sum + row.amountCents, 0);
  const installment = await db.installment.findUniqueOrThrow({ where: { id: item.installmentId } });
  return {
    balance: await recordedBalance(item),
    march: await settlementOn(item, "2026-03-31"),
    june: await settlementOn(item, "2026-06-30"),
    discount: sumOf("discount"),
    lateFee: sumOf("lateFee"),
    interestAndWaivers: sumOf("interestAndWaivers"),
    dueDate: installment.dueDate,
    suspendedUntil: installment.suspendedUntil,
  };
}

/**
 * Undoes with the receipts in place, and the long way in a twin installment: cancel the newest
 * first, undo and register the same amounts again. Both must end the same.
 */
async function undoBothWays(scenario: {
  before?: Receipt[];
  receipts: Receipt[];
  terms?: Parameters<typeof negotiate>[1];
}): Promise<{ item: Item; balance: number }> {
  const [kept, twin] = [await paymentFixture(PREFIX), await paymentFixture(PREFIX)];
  const sides = [];
  for (const item of [kept, twin]) {
    await receive(item, scenario.before ?? []);
    const agreementId = await negotiate(item, scenario.terms);
    sides.push({ agreementId, entries: await receive(item, scenario.receipts) });
  }
  const [direct, long] = sides;
  assert.ok(direct && long);

  const options = await optionsOf(kept);
  assert.equal(options?.blocker, null);
  await undo(direct.agreementId);

  for (const entry of long.entries.toReversed()) await cancel(entry);
  await undo(long.agreementId);
  await receive(
    twin,
    scenario.receipts.map((receipt, index) => {
      const entry = long.entries[index];
      assert.ok(entry);
      return { ...receipt, amountCents: entry.amountCents };
    }),
  );
  const result = await outcomeOf(kept);
  assert.deepEqual(result, await outcomeOf(twin));
  assert.equal(options.balanceAfterCents, result["balance"]);
  for (const entry of direct.entries) {
    const row = await db.paymentEntry.findUniqueOrThrow({ where: { id: entry.id } });
    assert.equal(row.amountCents, entry.amountCents);
  }
  return { item: kept, balance: await recordedBalance(kept) };
}

void describe("undoing a negotiation with receipts after it", () => {
  void it("keeps a partial receipt that still fits and charges what was forgiven", async () => {
    // 1,000.00 + 6.67 of interest until 10/02 - 100.00.
    const { balance } = await undoBothWays({
      receipts: [{ date: "2026-02-10", amountCents: 10_000 }],
    });
    assert.equal(balance, 90_667);
  });

  void it("charges the interest the longer deadline had stopped", async () => {
    // Fifteen days late: 10.00 of interest, all of it paid by the receipt.
    const { balance } = await undoBothWays({
      receipts: [{ date: "2026-02-15", amountCents: 20_167 }],
    });
    assert.equal(balance, 80_833);
  });

  void it("keeps several receipts, entered in and out of order", async () => {
    await undoBothWays({
      receipts: [
        { date: "2026-02-12", amountCents: 10_000 },
        { date: "2026-02-25", amountCents: 30_000 },
        { date: "2026-03-10", amountCents: 5_000 },
      ],
    });
    await undoBothWays({
      before: [{ date: "2026-02-03", amountCents: 7_000 }],
      terms: { reductionCents: 200 },
      receipts: [
        { date: "2026-03-10", amountCents: 5_000 },
        { date: "2026-02-05", amountCents: 10_000 },
        { date: "2026-02-10", amountCents: 30_000 },
        { date: "2026-02-10", amountCents: 1_000 },
      ],
    });
  });

  void it("reopens an installment the negotiation had let settle for less", async () => {
    const { balance } = await undoBothWays({ receipts: [{ date: "2026-02-15" }] });
    // 1,001.67 settled it; without the negotiation 1,010.00 were owed that day.
    assert.equal(balance, 833);
  });

  void it("keeps what staff typed or waived on the receipts", async () => {
    for (const charges of [
      { lateFeeCents: 500 },
      { interestCents: 300 },
      { interestCents: 0 },
      { forgiveCharges: true },
      { lateFeeCents: 500, forgiveCharges: true },
    ])
      await undoBothWays({
        receipts: [
          { date: "2026-02-15", amountCents: 20_000, charges },
          { date: "2026-03-05", amountCents: 10_000 },
        ],
      });
  });

  void it("keeps typed interest in place of the contractual one, past the agreed deadline", async () => {
    const receipt = { date: "2026-03-23", amountCents: 30_186, charges: { interestCents: 250 } };
    const item = await paymentFixture(PREFIX);
    const agreementId = await negotiate(item);
    await receive(item, [receipt]);
    await undo(agreementId);
    // 1,000.00 + 2.50 typed - 301.86, as if there had never been a negotiation.
    assert.equal(await recordedBalance(item), 70_064);
    const plain = await paymentFixture(PREFIX);
    await receive(plain, [receipt]);
    assert.deepEqual(await outcomeOf(item), await outcomeOf(plain));
  });

  void it("takes back a discount granted on a receipt that no longer settles", async () => {
    const receipt = { date: "2026-02-15", charges: { grantPunctualityDiscount: true } };
    const { item, balance } = await undoBothWays({ receipts: [receipt] });
    // 801.67 were enough with the negotiation; without it, 810.00 were needed for the discount.
    assert.equal(balance, 20_833);
    const discounts = await db.installmentAdjustment.count({
      where: { installmentId: item.installmentId, type: "DISCOUNT" },
    });
    assert.equal(discounts, 0);
  });

  void it("keeps the discount of a receipt dated before the due date", async () => {
    const { balance } = await undoBothWays({ receipts: [{ date: "2026-01-30" }] });
    assert.equal(balance, 0);
  });
});

void describe("undoing two negotiations with receipts between and after them", () => {
  void it("ends as cancelling everything, undoing both and registering again", async () => {
    const receipts = [
      { date: "2026-02-15", amountCents: 20_000 },
      { date: "2026-03-01", amountCents: 10_000 },
    ];
    const second = {
      now: new Date("2026-02-25T12:00:00Z"),
      newDueDate: "2026-03-10",
      reductionCents: 100,
    };
    const item = await paymentFixture(PREFIX);
    const first = await negotiate(item);
    await receive(item, receipts.slice(0, 1));
    const latest = await negotiate(item, second);
    await receive(item, receipts.slice(1));
    await undo(latest);

    const single = await paymentFixture(PREFIX);
    await negotiate(single);
    await receive(single, receipts);
    assert.deepEqual(await outcomeOf(item), await outcomeOf(single));

    await undo(first);
    const plain = await paymentFixture(PREFIX);
    await receive(plain, receipts);
    assert.deepEqual(await outcomeOf(item), await outcomeOf(plain));
  });
});

void describe("undoing with money given back", () => {
  void it("keeps the receipt and its partial refund, as if both came without the negotiation", async () => {
    const receipts = [
      {
        date: "2026-02-15",
        amountCents: 30_000,
        refund: { date: "2026-02-20", amountCents: 10_000 },
      },
      { date: "2026-03-05", amountCents: 5_000 },
    ];
    const item = await paymentFixture(PREFIX);
    const agreementId = await negotiate(item);
    await receive(item, receipts);
    await undo(agreementId);
    const plain = await paymentFixture(PREFIX);
    await receive(plain, receipts);
    assert.deepEqual(await outcomeOf(item), await outcomeOf(plain));
  });

  void it("accepts a receipt that only fits because part of it was given back", async () => {
    const { item, agreementId, entry } = await withoutRate();
    await refund(entry, { date: "2026-02-20", amountCents: 1_000 });
    await undo(agreementId);
    // 1,000.00 without any interest, less the 991.67 that are still held.
    assert.equal(await recordedBalance(item), 833);
  });
});

/** Settled with 6.67 of interest and 5.00 forgiven; then the contract stopped charging interest. */
async function withoutRate(): Promise<{ item: Item; agreementId: string; entry: Entry }> {
  const item = await paymentFixture(PREFIX);
  const agreementId = await negotiate(item);
  const entry = await pay(item, { date: "2026-02-10" });
  assert.equal(entry.amountCents, 100_167);
  await db.contract.update({
    where: { id: item.contractId },
    data: { interestRatePctMonthly: 0 },
  });
  return { item, agreementId, entry };
}

void describe("a receipt that no longer fits without the negotiation", () => {
  void it("is named by its ids, and cancelling it is enough to undo", async () => {
    const { item, agreementId, entry } = await withoutRate();
    const allocation = await db.paymentAllocation.findFirstOrThrow({
      where: { paymentEntryId: entry.id },
    });
    const options = await optionsOf(item);
    const receipt = {
      paymentEntryId: entry.id,
      paymentAllocationId: allocation.id,
      date: "2026-02-10",
      amountCents: 100_167,
    };
    assert.deepEqual(options?.receiptsToCancel, [receipt]);
    assert.equal(options.balanceAfterCents, null);
    assert.match(options.blocker ?? "", /R\$\s1\.001,67 em 10\/02\/2026.*Cancele/u);
    await assert.rejects(undo(agreementId), /R\$\s1\.001,67 em 10\/02\/2026.*Cancele/u);
    assert.equal(await recordedBalance(item), 0);

    await cancel(entry);
    const cleared = await optionsOf(item);
    assert.deepEqual(cleared?.receiptsToCancel, []);
    await undo(agreementId);
    assert.equal(await recordedBalance(item), 100_000);
  });
});

void describe("two people at the same time", () => {
  void it("undoes once and keeps the receipt once", async () => {
    const item = await paymentFixture(PREFIX);
    const agreementId = await negotiate(item);
    await pay(item, { date: "2026-02-10", amountCents: 10_000 });
    const answers = await Promise.all([undo(agreementId), undo(agreementId)]);
    assert.deepEqual(answers.map((answer) => answer.undone).toSorted(), [false, true]);
    assert.equal(await recordedBalance(item), 90_667);
  });

  void it("never leaves a receipt worked out with an undone negotiation", async () => {
    const receipt = { date: "2026-02-15", amountCents: 10_000 };
    const plain = await paymentFixture(PREFIX);
    await receive(plain, [receipt]);
    const item = await paymentFixture(PREFIX);
    const agreementId = await negotiate(item);
    const [undone, paid] = await Promise.allSettled([undo(agreementId), pay(item, receipt)]);
    assert.equal(undone.status, "fulfilled");
    // Whoever pays second is told the installment changed, and pays again with the new amounts.
    if (paid.status === "rejected") await pay(item, receipt);
    assert.deepEqual(await outcomeOf(item), await outcomeOf(plain));
  });

  void it("undoes while another person cancels the receipt", async () => {
    const item = await paymentFixture(PREFIX);
    const agreementId = await negotiate(item);
    const entry = await pay(item, { date: "2026-02-10", amountCents: 10_000 });
    await Promise.all([undo(agreementId), cancel(entry)]);
    const [balance, later] = [await recordedBalance(item), await settlementOn(item, "2026-02-15")];
    assert.ok(balance === 100_000 || balance === 100_667, String(balance));
    assert.equal(later, 101_000);
  });
});
