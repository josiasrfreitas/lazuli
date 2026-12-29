import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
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
  type Item,
} from "../support/payment-ledger.js";
import { paymentFixture } from "../support/payment-operation.js";

const PREFIX = "Cancel exact ";
const SEQUENCES = 40;
const LATER = "2026-06-30";
/** Given after every payment date of the sequences, as a deadline of its own day always is. */
const AGREEMENT = {
  now: new Date("2026-05-05T12:00:00Z"),
  newDueDate: "2026-05-20",
  reductionCents: 0,
};
type Step = {
  date: string;
  amountCents: number;
  charges?: ManualCharges;
  refund?: { date: string; amountCents: number };
};
type Pick = (below: number) => number;

void after(async () => {
  await cleanPaymentLedger(PREFIX);
  await db.$disconnect();
});

const fixture = (): Promise<Item> => paymentFixture(PREFIX);

/** A waiver is a discount too, but only of the charges. */
function kindOf(row: {
  type: string;
  chargeOnly: boolean;
}): "discount" | "lateFee" | "interestAndWaivers" {
  if (row.type === "LATE_FEE") return "lateFee";
  return row.type === "DISCOUNT" && !row.chargeOnly ? "discount" : "interestAndWaivers";
}

/** What the list says, what is asked later, and every fee, waiver and discount on the books. */
async function stateOf(item: Item): Promise<Record<string, number | undefined>> {
  const rows = await db.installmentAdjustment.findMany({
    where: { installmentId: item.installmentId },
    select: { type: true, chargeOnly: true, amountCents: true },
  });
  const sumOf = (kind: "discount" | "lateFee" | "interestAndWaivers"): number =>
    rows.filter((row) => kindOf(row) === kind).reduce((sum, row) => sum + row.amountCents, 0);
  return {
    listed: await recordedBalance(item),
    later: await settlementOn(item, LATER),
    discount: sumOf("discount"),
    lateFee: sumOf("lateFee"),
    interestAndWaivers: sumOf("interestAndWaivers"),
  };
}

async function enter(item: Item, step: Step): Promise<{ id: string; amountCents: number }> {
  const { refund: returned, ...payment } = step;
  const entry = await pay(item, payment);
  if (returned) await refund(entry, returned);
  return { id: entry.id, amountCents: entry.amountCents - (returned?.amountCents ?? 0) };
}

const CHOICES: (ManualCharges | undefined)[] = [
  undefined,
  { interestCents: 250 },
  { interestCents: 0 },
  { lateFeeCents: 700 },
  { lateFeeCents: 700, interestCents: 300 },
  { forgiveCharges: true },
  { lateFeeCents: 700, forgiveCharges: true },
  { grantPunctualityDiscount: true },
  { grantPunctualityDiscount: true, forgiveCharges: true },
];

void describe("a cancelled receipt leaves the installment as it was before it", () => {
  void it("asks for the same amount when the same receipt is entered again", async () => {
    const receipt = { date: "2026-03-23", amountCents: 30_186, charges: { interestCents: 250 } };
    const item = await fixture();
    await cancel(await enter(item, receipt));
    assert.equal(await recordedBalance(item), 100_000);
    await enter(item, receipt);
    // 1,000.00 + 2.50 typed - 301.86; the contract's own 34.00 were replaced by them.
    assert.equal(await recordedBalance(item), 70_064);
  });

  for (const [index, charges] of CHOICES.entries())
    void it(`whatever was chosen on it, part given back or not (${index + 1})`, async () => {
      const before = await stateOf(await fixture());
      for (const dates of [["2026-01-20"], ["2026-03-23"], ["2026-03-23", "2026-03-23"]]) {
        const [date = "", returnedOn] = dates;
        const item = await fixture();
        const step = { date, amountCents: 30_186, ...(charges ? { charges } : {}) };
        const returned = returnedOn ? { refund: { date: returnedOn, amountCents: 5000 } } : {};
        await cancel(await enter(item, { ...step, ...returned }));
        assert.deepEqual(await stateOf(item), before);
        const once = await fixture();
        await enter(once, step);
        await enter(item, step);
        assert.deepEqual(await stateOf(item), await stateOf(once));
      }
    });
});

/** Repeatable, so a failing sequence can be run again by its seed. */
function random(seed: number): Pick {
  let state = seed;
  return (below) => {
    state = (state * 48_271) % 2_147_483_647;
    return state % below;
  };
}

const chance = <Value extends object>(happens: boolean, value: Value): Value | object =>
  happens ? value : {};

async function choiceFor(item: Item, input: { date: string; pick: Pick }): Promise<object> {
  const { line } = await preview(item, { date: input.date });
  const chosen = CHOICES[input.pick(CHOICES.length)];
  const offered = (line?.chargeBasis?.punctualityDiscountCents ?? 0) > 0;
  return chance(Boolean(chosen) && (offered || !chosen?.grantPunctualityDiscount), {
    charges: chosen,
  });
}

/** The next receipt that fits, on any date; null when nothing more could be received. */
async function nextStep(item: Item, pick: Pick): Promise<Step | null> {
  const date = new Date(Date.UTC(2026, 0, 10 + pick(110))).toISOString().slice(0, 10);
  const asked = {
    date,
    ...(await choiceFor(item, { date, pick })),
    ...chance(pick(4) > 0, { amountCents: 100 + pick(40_000) }),
  };
  const { line } = await preview(item, asked);
  if (!line || line.quote.receivedCents <= 0 || line.quote.remainingCents < 0) return null;
  const amountCents = line.quote.receivedCents;
  const returned = { date: "2026-05-02", amountCents: 1 + pick(amountCents - 1) };
  return { ...asked, amountCents, ...chance(pick(4) === 0, { refund: returned }) };
}

type Story = {
  steps: Step[];
  entries: { id: string; amountCents: number }[];
  /** The receipt after which more time was given; null without it. */
  agreedAt: number | null;
};

async function receiveSome(item: Item, pick: Pick): Promise<Story> {
  const story: Story = { steps: [], entries: [], agreedAt: null };
  const wanted = pick(3) === 0 ? pick(3) : null;
  const count = 1 + pick(4);
  while (story.steps.length < count) {
    const step = await nextStep(item, pick);
    if (!step) break;
    story.entries.push(await enter(item, step));
    story.steps.push(step);
    const isNow = wanted === story.steps.length - 1 && (await recordedBalance(item)) > 0;
    if (!isNow) continue;
    await negotiate(item, AGREEMENT);
    story.agreedAt = wanted;
  }
  return story;
}

/** The same story told without one of its receipts; false when the rest does not stand alone. */
async function tellWithout(item: Item, story: Story & { mistaken: number }): Promise<boolean> {
  try {
    for (const [index, step] of story.steps.entries()) {
      if (index !== story.mistaken) await enter(item, step);
      if (index === story.agreedAt) await negotiate(item, AGREEMENT);
    }
    return true;
  } catch {
    return false;
  }
}

void describe("cancelling any receipt of a sequence", () => {
  for (let seed = 1; seed <= SEQUENCES; seed += 1)
    void it(`ends as if it had never been entered, seed ${seed}`, async (context) => {
      const pick = random(seed);
      const item = await fixture();
      const story = await receiveSome(item, pick);
      const mistaken = pick(Math.max(1, story.steps.length));
      const [entry, step] = [story.entries[mistaken], story.steps[mistaken]];
      // A refund of the cancelled receipt did happen, on its own dates: checked above.
      if (!entry || step?.refund) {
        context.skip("nothing to compare");
        return;
      }
      const never = await fixture();
      if (!(await tellWithout(never, { ...story, mistaken }))) {
        context.skip("the other receipts do not stand alone");
        return;
      }
      await cancel(entry);
      const described = JSON.stringify({ steps: story.steps, mistaken, at: story.agreedAt });
      assert.deepEqual(await stateOf(item), await stateOf(never), described);
    });
});
