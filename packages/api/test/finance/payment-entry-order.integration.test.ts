import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { db } from "@lazuli/db";
import type { ManualCharges } from "@lazuli/validators";
import {
  cancel,
  cleanPaymentLedger,
  negotiate,
  pay,
  preview,
  recordedBalance,
  refund,
  settlementOn,
  undo,
  type Item,
} from "../support/payment-ledger.js";
import { paymentFixture } from "../support/payment-operation.js";

type Receipt = Awaited<ReturnType<typeof pay>>;
const PREFIX = "Payment entry order ";
void after(async () => {
  await cleanPaymentLedger(PREFIX);
  await db.$disconnect();
});

/** R$ 1.000,00 due 31/01/2026, 2% a month, 20% for punctuality: 800,00 settle it on time. */
const fixture = (): Promise<Item> => paymentFixture(PREFIX);

void describe("a punctuality discount completed by payments entered out of order", () => {
  void it("is granted although a negotiation came later", async () => {
    const item = await fixture();
    await pay(item, { date: "2026-01-25", amountCents: 20_000 });
    const agreementId = await negotiate(item);
    const suggested = await preview(item, { date: "2026-01-20" });
    assert.equal(suggested.line?.quote.receivedCents, 60_000);
    await pay(item, { date: "2026-01-20", amountCents: 60_000 });
    assert.equal(await recordedBalance(item), 0);
    assert.equal(await settlementOn(item, "2026-04-30").catch(() => 0), 0);
    await undo(agreementId);
    assert.equal(await recordedBalance(item), 0);
  });

  void it("is granted although a cancelled receipt had left interest behind", async () => {
    const item = await fixture();
    await cancel(await pay(item, { date: "2026-02-15" }));
    await pay(item, { date: "2026-01-25", amountCents: 20_000 });
    const suggested = await preview(item, { date: "2026-01-20" });
    assert.equal(suggested.line?.quote.receivedCents, 60_000);
    await pay(item, { date: "2026-01-20", amountCents: 60_000 });
    assert.equal(await recordedBalance(item), 0);
  });

  void it("is granted when a later payment turns out to be too much, which goes elsewhere", async () => {
    const item = await fixture();
    await pay(item, { date: "2026-01-25", amountCents: 20_000 });
    const extra = await pay(item, { date: "2026-02-10", amountCents: 5000 });
    // 600 + 200 settle on 25/01, so the 50 of 10/02 are left over: said both ways, never 599.99.
    for (const amountCents of [undefined, 60_000]) {
      const refused = await preview(item, {
        date: "2026-01-20",
        ...(amountCents === undefined ? {} : { amountCents }),
      });
      assert.match(
        refused.error ?? "",
        /com R\$\s600,00 em 20\/01\/2026, sobram R\$\s50,00.*Estorne R\$\s50,00.*com a data 10\/02\/2026/u,
      );
    }
    await cancel(extra);
    await pay(item, { date: "2026-01-20", amountCents: 60_000 });
    assert.equal(await recordedBalance(item), 0);
    const [discount] = await db.installmentAdjustment.findMany({
      where: { installmentId: item.installmentId, type: "DISCOUNT", deletedAt: null },
    });
    assert.equal(discount?.amountCents, -20_000);
    assert.equal(discount.effectiveDate?.toISOString().slice(0, 10), "2026-01-25");
    const other = await fixture();
    await pay(other, { date: "2026-02-10", amountCents: 5000 });
  });
});

void describe("a payment dated before a refund", () => {
  void it("is accepted with its real date", async () => {
    const item = await fixture();
    // 1,013.33 settle on 20/02 and 500 go back on 25/02; 300 of 10/02 had been forgotten.
    const settled = await pay(item, { date: "2026-02-20" });
    await refund(settled, { date: "2026-02-25", amountCents: 50_000 });
    await pay(item, { date: "2026-02-10", amountCents: 30_000 });
    // 667 until 10/02 and 471 on 70,667 until 20/02: 101,138 due, 81,333 kept.
    assert.equal(await recordedBalance(item), 101_138 - (101_333 - 50_000 + 30_000));
  });

  void it("is accepted even when nothing was owed on that date", async () => {
    const item = await fixture();
    const settled = await pay(item, { date: "2026-02-10" });
    await refund(settled, { date: "2026-02-25", amountCents: 50_000 });
    const suggested = await preview(item, { date: "2026-02-15" });
    assert.equal(suggested.line?.quote.receivedCents, 50_000);
    await pay(item, { date: "2026-02-15", amountCents: 30_000 });
    assert.equal(await recordedBalance(item), 20_000);
    const refused = await preview(item, { date: "2026-02-15", amountCents: 20_001 });
    assert.ok(refused.error);
  });
});

/** 200,00 on 10/02 and 812,04 on 20/02 settle it; 50,00 of 05/02 had been forgotten. */
async function settledWithoutOne(): Promise<{
  item: Item;
  last: { id: string; amountCents: number };
  cents: number;
}> {
  const item = await fixture();
  await pay(item, { date: "2026-02-10", amountCents: 20_000 });
  const last = await pay(item, { date: "2026-02-20" });
  assert.equal(last.amountCents, 81_204);
  const refused = await preview(item, { date: "2026-02-05", amountCents: 5000 });
  const step =
    /Estorne R\$\s(\d+),(\d+) desse recebimento.*lance os R\$\s\1,\2 em outra parcela, com a data 20\/02\/2026/u;
  const found = step.exec(refused.error ?? "");
  assert.ok(found, refused.error ?? "");
  return { item, last, cents: Number(`${found[1]}${found[2]}`) };
}

void describe("a forgotten payment on an installment already settled", () => {
  void it("is registered after moving exactly what is left over to another installment", async () => {
    const { item, last, cents } = await settledWithoutOne();
    assert.ok(cents > 5000 && cents < 5100);
    await cancel(last, cents);
    await pay(item, { date: "2026-02-05", amountCents: 5000 });
    assert.equal(await recordedBalance(item), 0);
    const other = await fixture();
    await pay(other, { date: "2026-02-20", amountCents: cents });
    const entries = await db.paymentAllocation.aggregate({
      where: { installmentId: { in: [item.installmentId, other.installmentId] } },
      _sum: { amountCents: true },
    });
    // Everything the family paid is on the books: 200.00 + 812.04 + 50.00.
    assert.equal((entries._sum.amountCents ?? 0) - cents, 106_204);
  });

  void it("is registered after recording what went back to the family", async () => {
    const { item, last, cents } = await settledWithoutOne();
    await refund(last, { date: "2026-02-25", amountCents: cents });
    await pay(item, { date: "2026-02-05", amountCents: 5000 });
    assert.equal(await recordedBalance(item), 0);
  });

  void it("spreads what is left over across several receipts", async () => {
    const item = await fixture();
    const first = await pay(item, { date: "2026-02-10", amountCents: 90_000 });
    const second = await pay(item, { date: "2026-02-20" });
    const refused = await preview(item, { date: "2026-02-05", amountCents: 50_000 });
    const [, newest, oldest] =
      /Estorne R\$\s([\d,]+) do recebimento de 20\/02\/2026 e R\$\s([\d,]+) do recebimento de 10\/02\/2026/u.exec(
        refused.error ?? "",
      ) ?? [];
    assert.ok(newest && oldest, refused.error ?? "");
    await cancel(second, Number(newest.replace(",", "")));
    await cancel(first, Number(oldest.replace(",", "")));
    await pay(item, { date: "2026-02-05", amountCents: 50_000 });
    // Only what 10 days on the part taken out of 10/02 cost may be left, never money over.
    const balance = await recordedBalance(item);
    assert.ok(balance >= 0 && balance < 500, String(balance));
  });
});

void describe("entries found by reference, not by their text", () => {
  void it("keeps a receipt's waiver when a negotiation used the same words", async () => {
    const item = await fixture();
    const reason = "Encargos perdoados no recebimento";
    const receipt = await pay(item, {
      date: "2026-02-10",
      amountCents: 10_000,
      charges: { lateFeeCents: 500, interestCents: 0, forgiveCharges: true },
    });
    assert.equal(await recordedBalance(item), 90_000);
    const agreementId = await negotiate(item, {
      now: new Date("2026-02-20T12:00:00Z"),
      newDueDate: "2026-03-10",
      reductionCents: 500,
      reason,
    });
    // Ten days on 90,000: 600 of interest, 500 of them forgiven.
    assert.equal(await recordedBalance(item), 90_100);
    // Nothing of the negotiation goes with the receipt, nor stays of the receipt without it.
    await cancel(receipt);
    const forgiven = await db.installmentAdjustment.findMany({
      where: { agreementId, role: "AGREEMENT_FORGIVENESS", deletedAt: null },
    });
    assert.equal(forgiven.length, 1);
    await undo(agreementId);
    const standing = await db.installmentAdjustment.findMany({
      where: { installmentId: item.installmentId, deletedAt: null },
      select: { role: true },
    });
    assert.deepEqual(standing, []);
    assert.equal(await recordedBalance(item), 100_000);
  });
});

void describe("cancelling a receipt works out the ones that stand again", () => {
  /** 200,00 on 25/01 and 100,00 on 10/02, the 200,00 then cancelled: only 10/02 stands. */
  const cases: { charges?: ManualCharges; owed: number }[] = [
    { charges: { forgiveCharges: true }, owed: 90_000 },
    { charges: { interestCents: 0 }, owed: 90_000 },
    { charges: { interestCents: 321, lateFeeCents: 543 }, owed: 90_864 },
    { owed: 90_667 },
  ];
  void it("asks for the same in the list and at settlement, in either order", async () => {
    for (const { charges, owed } of cases)
      for (const earlierFirst of [true, false]) {
        const item = await fixture();
        const standing = {
          date: "2026-02-10",
          amountCents: 10_000,
          ...(charges ? { charges } : {}),
        };
        if (!earlierFirst) await pay(item, standing);
        const earlier = await pay(item, { date: "2026-01-25", amountCents: 20_000 });
        if (earlierFirst) await pay(item, standing);
        await cancel(earlier);
        const context = JSON.stringify({ charges, earlierFirst });
        assert.equal(await recordedBalance(item), owed, context);
        assert.equal(await settlementOn(item, "2026-02-10"), owed, context);
      }
  });

  void it("applies a waiver that had nothing to waive while the other receipt stood", async () => {
    for (const charges of [{ forgiveCharges: true }, { interestCents: 0 }]) {
      const item = await fixture();
      const first = await pay(item, { date: "2026-02-10", amountCents: 20_000 });
      await pay(item, { date: "2026-02-10", amountCents: 10_000, charges });
      assert.equal(await recordedBalance(item), 70_667);
      await cancel(first);
      assert.equal(await recordedBalance(item), 90_000);
      assert.equal(await settlementOn(item, "2026-02-10"), 90_000);
    }
  });

  void it("works out later receipts again when a refund is dated before them", async () => {
    const item = await fixture();
    const first = await pay(item, { date: "2026-02-10", amountCents: 50_000 });
    await pay(item, { date: "2026-02-20", amountCents: 10_000 });
    await refund(first, { date: "2026-02-15", amountCents: 30_000 });
    assert.equal(await recordedBalance(item), await settlementOn(item, "2026-02-20"));
  });
});

/** Other tests may leave entries of their own to review, so only this one's are looked at. */
function link(): string {
  const { stdout, stderr } = spawnSync(
    "node",
    [fileURLToPath(new URL("../../../../infra/deploy/link-adjustments.mjs", import.meta.url))],
    { encoding: "utf8" },
  );
  assert.match(stdout, /^(PASS|REVIEW): \d+ entries linked/u, stderr);
  return stdout;
}

/** The previous version records the same entries, only without the new columns. */
async function forgetLinks(item: Item): Promise<void> {
  const where = { installmentId: item.installmentId };
  await db.installmentAdjustment.updateMany({
    where,
    data: { role: null, paymentAllocationId: null, agreementId: null },
  });
  await db.paymentAllocation.updateMany({
    where,
    data: { grantsPunctuality: false, replacesInterest: false, forgivesCharges: false },
  });
  // It also recorded a negotiation after its entries.
  await db.installmentAgreement.updateMany({ where, data: { createdAt: new Date() } });
}

void describe("receipts written by the previous version during a deploy", () => {
  void it("are linked by the script, which can run again", async () => {
    const item = await fixture();
    const charges = { interestCents: 321, lateFeeCents: 543 };
    const receipt = await pay(item, { date: "2026-02-10", amountCents: 10_000, charges });
    const granted = await fixture();
    await pay(granted, { date: "2026-02-15", charges: { grantPunctualityDiscount: true } });
    const agreed = await fixture();
    const agreementId = await negotiate(agreed);
    for (const each of [item, granted, agreed]) await forgetLinks(each);
    link();
    assert.match(link(), /^(PASS|REVIEW): 0 entries linked/u);
    await cancel(receipt);
    assert.equal(await recordedBalance(item), 100_000);
    await undo(agreementId);
    assert.equal(await recordedBalance(agreed), 100_000);
    const allocation = await db.paymentAllocation.findFirstOrThrow({
      where: { installmentId: granted.installmentId },
    });
    assert.equal(allocation.grantsPunctuality, true);
  });

  void it("are linked before a cancellation, a refund or an undo when the script has not run", async () => {
    const charges = { interestCents: 321, lateFeeCents: 543 };
    const old = async (): Promise<{ item: Item; receipt: Receipt }> => {
      const item = await fixture();
      const receipt = await pay(item, { date: "2026-02-10", amountCents: 10_000, charges });
      await forgetLinks(item);
      return { item, receipt };
    };
    const cancelled = await old();
    await cancel(cancelled.receipt);
    assert.equal(await recordedBalance(cancelled.item), 100_000);
    assert.equal(await settlementOn(cancelled.item, "2026-02-10"), 100_667);

    const returned = await old();
    const before = await recordedBalance(returned.item);
    await refund(returned.receipt, { date: "2026-02-10", amountCents: 10_000 });
    assert.equal(await recordedBalance(returned.item), before + 10_000);
    const entries = await db.installmentAdjustment.findMany({
      where: { installmentId: returned.item.installmentId, deletedAt: null },
    });
    assert.ok(entries.length > 0 && entries.every((row) => row.role !== null));

    const agreed = await fixture();
    const agreementId = await negotiate(agreed);
    await forgetLinks(agreed);
    await undo(agreementId);
    assert.equal(await recordedBalance(agreed), 100_000);
  });

  void it("keep what two receipts may have charged until both are cancelled", async () => {
    for (const newestFirst of [true, false]) {
      const item = await fixture();
      const receipts = [
        await pay(item, { date: "2026-02-10", amountCents: 10_000 }),
        await pay(item, {
          date: "2026-02-10",
          amountCents: 10_000,
          charges: { interestCents: 222, lateFeeCents: 444 },
        }),
      ];
      await forgetLinks(item);
      await db.paymentEntry.updateMany({
        where: { id: { in: receipts.map((row) => row.id) } },
        data: { createdAt: new Date() },
      });
      assert.match(link(), new RegExp(`installment ${item.installmentId}: \\d+ tied, 0`, "u"));
      const before = await recordedBalance(item);
      const [first, second] = newestFirst ? receipts.toReversed() : receipts;
      assert.ok(first && second);
      await cancel(first);
      assert.equal(await recordedBalance(item), before + 10_000);
      await cancel(second);
      assert.equal(await recordedBalance(item), 100_000);
    }
  });

  void it("lose a discount no longer earned even when its receipt cannot be told", async () => {
    const item = await fixture();
    const first = await pay(item, { date: "2026-01-20", amountCents: 20_000 });
    const second = await pay(item, { date: "2026-01-20" });
    assert.equal(await recordedBalance(item), 0);
    await forgetLinks(item);
    await db.paymentEntry.updateMany({
      where: { id: { in: [first.id, second.id] } },
      data: { createdAt: new Date() },
    });
    await cancel(first);
    assert.equal(await recordedBalance(item), 40_000);
  });
});

type Step = { date: string; amountCents: number; charges?: ManualCharges };
const SEQUENCES = 20;
const DUE_DATE = "2026-01-31";

/** Mulberry32: the same seed always makes the same payments, so a failure can be repeated. */
function random(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state + 1_831_565_813) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) % below;
  };
}

function shuffled<Row>(rows: Row[], pick: (below: number) => number): Row[] {
  const rest = [...rows];
  const result: Row[] = [];
  while (rest.length > 0) result.push(...rest.splice(pick(rest.length), 1));
  return result;
}

function randomCharges(
  pick: (below: number) => number,
  discountOffered: boolean,
): ManualCharges | undefined {
  const options: (ManualCharges | undefined)[] = [
    undefined,
    undefined,
    { forgiveCharges: true },
    { interestCents: 0 },
    { interestCents: 1 + pick(900) },
    { lateFeeCents: 1 + pick(900) },
    { lateFeeCents: 1 + pick(900), forgiveCharges: true },
    { interestCents: 1 + pick(900), forgiveCharges: true },
    discountOffered ? { grantPunctualityDiscount: true } : undefined,
    discountOffered ? { grantPunctualityDiscount: true, forgiveCharges: true } : undefined,
  ];
  return options[pick(options.length)];
}

function randomDates(pick: (below: number) => number): string[] {
  const day = 86_400_000;
  const dates = new Set<string>();
  const count = 2 + pick(3);
  while (dates.size < count)
    dates.add(new Date(Date.UTC(2026, 0, 15) + pick(60) * day).toISOString().slice(0, 10));
  return [...dates].toSorted();
}

/** The form only offers the discount while there is one to grant. */
async function offersDiscount(item: Item, date: string): Promise<boolean> {
  const { line } = await preview(item, { date });
  return (line?.chargeBasis?.punctualityDiscountCents ?? 0) > 0;
}

/** The next payment as it happened, or null when nothing more could be received. */
async function payNext(
  item: Item,
  input: { date: string; last: boolean; pick: (below: number) => number },
): Promise<Step | null> {
  const { date, last, pick } = input;
  const offered = await offersDiscount(item, date);
  // Fees and interest only exist after the due date.
  const typed = date > DUE_DATE ? randomCharges(pick, offered) : undefined;
  const charges = typed ? { charges: typed } : {};
  const amount = last && pick(3) > 0 ? {} : { amountCents: 100 + pick(45_000) };
  const { line } = await preview(item, { date, ...amount, ...charges });
  if (!line || line.quote.receivedCents <= 0 || line.quote.remainingCents < 0) return null;
  const step = { date, amountCents: line.quote.receivedCents, ...charges };
  await pay(item, step);
  return step;
}

/** Two to four payments on different days, entered in the order they happened. */
async function payInOrder(item: Item, pick: (below: number) => number): Promise<Step[]> {
  const dates = randomDates(pick);
  const steps: Step[] = [];
  for (const date of dates) {
    const step = await payNext(item, { date, last: date === dates.at(-1), pick });
    if (!step) break;
    steps.push(step);
  }
  return steps;
}

/** One of the payments, cancelled in full or in part; null for sequences without it. */
type Mistake = { step: Step; amountCents: number } | null;

function randomMistake(steps: Step[], pick: (below: number) => number): Mistake {
  const step = steps[pick(steps.length)];
  if (!step || pick(3) === 0) return null;
  const whole = pick(2) === 0;
  return { step, amountCents: whole ? step.amountCents : 1 + pick(step.amountCents) };
}

/** Enters the payments and cancels the mistaken one any time after it was entered. */
async function enter(
  item: Item,
  input: { steps: Step[]; mistake: Mistake; pick: (below: number) => number },
): Promise<void> {
  const { steps, mistake, pick } = input;
  const from = mistake ? steps.indexOf(mistake.step) : -1;
  const at = from + pick(steps.length - from);
  let mistaken: { id: string; amountCents: number } | null = null;
  for (const [index, step] of steps.entries()) {
    const entry = await pay(item, step);
    if (index === from) mistaken = entry;
    if (mistake && mistaken && index === at) await cancel(mistaken, mistake.amountCents);
  }
}

/** The list and the settlement of the last payment's date must be the same money. */
async function assertAgrees(
  item: Item,
  { last, context }: { last: string; context: string },
): Promise<void> {
  const { line } = await preview(item, { date: last });
  const listed = await recordedBalance(item);
  assert.equal(line?.quote.balanceCents, listed, context);
  assert.equal(line?.quote.newInterestCents, 0, context);
}

void describe("any entry order ends on the same cents as the order of the payments", () => {
  for (let seed = 1; seed <= SEQUENCES; seed += 1)
    void it(`seed ${seed}`, async () => {
      const pick = random(seed);
      const steps = await payInOrder(await fixture(), pick);
      const mistake = randomMistake(steps, pick);
      const ordered = await fixture();
      await enter(ordered, { steps, mistake, pick: (below) => below - 1 });
      const entered = shuffled(steps, pick);
      const mixed = await fixture();
      await enter(mixed, { steps: entered, mistake, pick });
      const context = JSON.stringify({ entered, mistake });
      assert.equal(await recordedBalance(mixed), await recordedBalance(ordered), context);
      // A receipt cancelled in full leaves nothing, not even the interest until its date.
      const standing = steps.filter(
        (step) => step !== mistake?.step || mistake.amountCents < step.amountCents,
      );
      const last = standing.at(-1)?.date ?? DUE_DATE;
      for (const item of [mixed, ordered]) await assertAgrees(item, { last, context });
      const later = await preview(mixed, { date: "2026-04-30" });
      const expected = await preview(ordered, { date: "2026-04-30" });
      assert.equal(
        later.line?.quote.settlementCents,
        expected.line?.quote.settlementCents,
        context,
      );
    });
});
