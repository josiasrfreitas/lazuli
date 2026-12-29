import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import {
  fitReceipt,
  quoteSettlement,
  recordReceipt,
  settledFrom,
  settlementKnownOn,
  type ReceiptChoice,
} from "@lazuli/domain";
import { accountOf, expectedOn, termOf } from "@lazuli/domain/student-ledger";
import type { StudentLedger } from "@lazuli/validators";
import { ledgerPage, type LedgerPage } from "../support/ledger-scenario.js";
import { now, reason, receive, scenario, type Scene } from "../support/restructure-scenario.js";

const DUE = "2025-12-01";
const PARTIAL_ON = "2025-12-20";
/** Before, on and after the due date, up to a year. */
const DAYS = [
  "2025-11-20",
  DUE,
  "2025-12-02",
  "2025-12-16",
  "2025-12-20",
  "2025-12-21",
  "2025-12-31",
  "2026-01-30",
  "2026-02-10",
  "2026-03-20",
  "2026-05-30",
  "2026-12-01",
];
/** Not even one is a round number of cents a month. */
const CHARGES = 16;
const ODD_CENTS = 37;
const lines = Array.from({ length: CHARGES }, (_row, index): [string, number] => [
  DUE,
  10_000 + index * ODD_CENTS,
]);
const term: [string, string] = ["2025-11-01", "2026-12-31"];
void after(() => db.$disconnect());

type Answer = { suggested: number; owed: number; discount: number } | string;
/** What the server asks for on a day, or why it takes nothing. */
async function served({ service, ids }: Scene, on: string): Promise<Answer[]> {
  const quotes = await service.previewPayments(
    { date: on, items: ids.map((installmentId) => ({ installmentId })) },
    new Date(`${on}T15:00:00Z`),
  );
  return quotes.map(({ line, guidance }) =>
    line
      ? {
          suggested: line.quote.receivedCents,
          owed: line.quote.settlementCents,
          discount: line.quote.discountCents,
        }
      : `fits ${guidance?.fitsCents}`,
  );
}

/** The same question answered by the page, from the timeline it read. */
function answered(page: LedgerPage, { id, on }: { id: string; on: string }): Answer {
  const { priced, refusal } = fitReceipt({
    history: page.ledger.timelines[id]!,
    date: on,
    recordedAt: `${on}T15:00:00.000Z`,
  });
  if (refusal) return `fits ${refusal.kind === "LEFT_OVER" ? refusal.fitsCents : 0}`;
  const { receivedCents, settlementCents, discountCents } = priced.quote;
  return { suggested: receivedCents, owed: settlementCents, discount: discountCents };
}

/** Every charge's amount is told by its timeline too. */
function assertAmounts(ledger: StudentLedger): void {
  for (const charge of ledger.charges) {
    const { cents, id, settled } = charge;
    const { enrollment } = accountOf(ledger, charge);
    const { nominalCents, principalAdjustments } = ledger.timelines[id]!;
    const adjusted = principalAdjustments.reduce((sum, row) => sum + row.amountCents, nominalCents);
    assert.equal(
      cents - (termOf({ charge, enrollment }, "discount") ?? 0),
      adjusted + (settled?.punctual ?? 0) + (settled?.forgiven ?? 0),
    );
  }
}

/**
 * The page asks for the same money as the server's own quote, to the cent, on every day, and says
 * no on the same ones. Returns how many answers were compared.
 */
async function compare(scene: Scene, page: LedgerPage): Promise<number> {
  const { ledger } = page;
  let compared = 0;
  assertAmounts(ledger);
  for (const on of DAYS) {
    const answers = await served(scene, on);
    for (const [index, answer] of answers.entries()) {
      const id = scene.ids[index]!;
      if (page.charge(id).canceled) continue;
      const where = `${on}, ${page.charge(id).cents}`;
      assert.deepEqual(answered(page, { id, on }), answer, where);
      if (typeof answer === "string") continue;
      const { total, suggestedFee } = expectedOn(accountOf(ledger, page.charge(id)), on);
      const day = quoteSettlement(settlementKnownOn(ledger.timelines[id]!, on));
      assert.equal(total - suggestedFee, day.settlementCents, where);
      compared += 1;
    }
  }
  return compared;
}

for (const pct of [2, 1.37, 2.4999])
  void test(`the page and the server ask for the same money at ${pct}% a month`, async () => {
    await scenario({ lines, interestPct: pct, discountPct: 10, term }, async (scene) => {
      const page = await ledgerPage(scene);
      assert.equal(await compare(scene, page), CHARGES * DAYS.length);
      const [late, early, spare, fixed, own, longer, dated, waived] = scene.ids as [
        ...[string, string, string, string, string, string, string, string],
      ];
      await page.receive({ id: late, on: PARTIAL_ON, cents: 3_000, answer: "open" });
      await page.receive({ id: early, on: "2025-11-28", cents: 3_000, answer: "open" });
      await page.receive({ id: spare, on: PARTIAL_ON, cents: 10, answer: "open" });
      await page.change(fixed, { own: { discount: 500 }, discountTitle: "Acerto" });
      await page.change(own, { own: { interest: 301, punctuality: 502 } });
      const { interest } = expectedOn(accountOf(page.ledger, page.charge(longer)), "2026-01-30");
      const due = "2026-02-20";
      await page.change(longer, { due, extended: { on: "2026-01-30", owed: interest, from: due } });
      await scene.tx.installmentAdjustment.create({
        data: {
          installmentId: dated,
          type: "DISCOUNT",
          amountCents: -500,
          effectiveDate: new Date("2025-12-16"),
        },
      });
      await scene.tx.installment.update({
        where: { id: waived },
        data: { waivedAt: now, waivedReason: reason },
      });
      await page.reload();
      assert.ok((await compare(scene, page)) > CHARGES * 6);
    });
  });

void test("an agreement is part of the price on every day after it", async () => {
  await scenario({ lines, interestPct: 1.37, discountPct: 20, term }, async (scene) => {
    const { service, ids } = scene;
    const [first, second] = ids as [string, string];
    const page = await ledgerPage(scene);
    await page.receive({ id: second, on: PARTIAL_ON, cents: 3_000, answer: "open" });
    for (const [newDueDate, day] of [
      ["2026-02-20", "2026-01-30"],
      ["2026-03-20", "2026-02-25"],
    ] as const) {
      const agreedAt = new Date(`${day}T15:00:00Z`);
      const request = {
        rows: [first, second].map((installmentId) => ({
          installmentId,
          reductionCents: 50,
          forgiveCharges: false,
        })),
        newDueDate,
      };
      const { version } = await service.previewTreatment(request, agreedAt);
      await service.confirmTreatment(
        { ...request, version, commandId: randomUUID(), reason },
        { actorName: "Financeiro", now: agreedAt },
      );
      await page.reload();
      assert.ok((await compare(scene, page)) > CHARGES * 4);
    }
  });
});

void test("a discount in the contract is charged the same by the page and by a payment", async () => {
  await scenario({ lines, interestPct: 2, discountPct: 10, term }, async (scene) => {
    const [first] = scene.ids as [string];
    // The column alone lowers nothing: every charge has its own entry, which both sides read.
    await scene.tx.contract.update({
      where: { id: scene.contractId },
      data: { fixedDiscountCents: 500 },
    });
    const page = await ledgerPage(scene);
    await compare(scene, page);
    await page.change(first, { own: {} });
    // R$ 100,00 less R$ 5,00, less 10% on time.
    const quote = expectedOn(accountOf(page.ledger, page.charge(first)), DUE);
    assert.equal(quote.total, 8_550);
    await compare(scene, page);
  });
});

/** The same seed always makes the same facts, so a failure can be repeated. */
function random(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    return (state >>> 8) % below;
  };
}
const START = Date.UTC(2025, 10, 20);
const DAY = 86_400_000;
const dayAt = (offset: number): string => new Date(START + offset * DAY).toISOString().slice(0, 10);

/** A receipt entered in any order, checked before and after the server records it. */
async function receiveAnyDay(
  { scene, page }: { scene: Scene; page: LedgerPage },
  { id, on, cents, choice }: { id: string; on: string; cents?: number; choice?: ReceiptChoice },
): Promise<void> {
  const history = page.ledger.timelines[id]!;
  const request = { history, date: on, amountCents: cents, choice, recordedAt: now.toISOString() };
  const { priced, refusal } = fitReceipt(request);
  const charges = choice && {
    lateFeeCents: choice.lateFeeCents,
    interestCents: choice.interestCents,
    forgiveCharges: choice.forgivesCharges,
  };
  const answer = receive(scene, {
    id,
    date: on,
    ...(cents !== undefined && { cents }),
    ...(charges && { charges }),
  });
  if (refusal || priced.quote.receivedCents <= 0 || priced.quote.remainingCents < 0) {
    await assert.rejects(answer, /(?:Parcela|Mensalidade) \d/u);
    return;
  }
  const { amountCents } = await answer;
  assert.equal(amountCents, priced.quote.receivedCents);
  const before = new Set(page.charge(id).receipts.map((row) => row.id));
  await page.reload();
  const { receipts, settled } = page.charge(id);
  const sourceId = receipts.find((row) => !before.has(row.id))!.id;
  const after = recordReceipt(request, { priced, sourceId });
  assert.deepEqual(settledFrom(after, receipts), settled);
  for (const day of DAYS) {
    const quote = (from: typeof history): Answer =>
      answered({ ...page, ledger: { ...page.ledger, timelines: { [id]: from } } }, { id, on: day });
    assert.deepEqual(quote(after), quote(page.ledger.timelines[id]!), `${on}, then ${day}`);
  }
}

const SEEDS = 20;
for (let seed = 1; seed <= SEEDS; seed += 1)
  void test(`facts in any order cost the same on the page and on the server, seed ${seed}`, async () => {
    const pick = random(seed);
    const terms = {
      interestPct: [2, 1.37, 0.3333, 9.8765][pick(4)]!,
      discountPct: [0, 10, 7.5, 20][pick(4)]!,
    };
    const some = lines.slice(0, 4).map(([due, cents]): [string, number] => [due, cents + pick(99)]);
    await scenario({ lines: some, term, ...terms }, async (scene) => {
      const page = await ledgerPage(scene);
      for (let step = 0; step < 8; step += 1) {
        const id = scene.ids[pick(scene.ids.length)]!;
        const on = dayAt(pick(70));
        const kind = pick(6);
        switch (kind) {
          case 0: {
            await discountSome(scene, { id, cents: 1 + pick(700), on: dayAt(pick(120)) });
            break;
          }
          case 1: {
            await negotiateSome(scene, { id, reductionCents: pick(20) });
            break;
          }
          case 2: {
            await refundSome(scene, { id, cents: 1 + pick(6_000) });
            break;
          }
          default: {
            await receiveAnyDay(
              { scene, page },
              {
                id,
                on,
                ...(pick(3) > 0 && { cents: 1 + pick(6_000) }),
                ...(pick(3) === 0 && {
                  choice: [
                    { lateFeeCents: 200 },
                    { interestCents: pick(300) },
                    { forgivesCharges: true },
                  ][pick(3)]!,
                }),
              },
            );
          }
        }
        await page.reload();
        await compare(scene, page);
      }
    });
  });

async function discountSome(
  { tx }: Scene,
  { id, cents, on }: { id: string; cents: number; on: string },
): Promise<void> {
  await tx.installmentAdjustment.create({
    data: {
      installmentId: id,
      type: "DISCOUNT",
      amountCents: -cents,
      effectiveDate: new Date(on),
    },
  });
}

/** Skipped when the charge cannot be negotiated, as on the page. */
async function negotiateSome(
  { service }: Scene,
  { id, reductionCents }: { id: string; reductionCents: number },
): Promise<void> {
  const request = {
    rows: [{ installmentId: id, reductionCents, forgiveCharges: false }],
    newDueDate: "2026-02-20",
  };
  const plan = await service.previewTreatment(request, now).catch(() => null);
  if (!plan) return;
  await service.confirmTreatment(
    { ...request, version: plan.version, commandId: randomUUID(), reason },
    { actorName: "Financeiro", now },
  );
}

/** Gives back part of the newest receipt, or all of it. */
async function refundSome(
  { tx, service }: Scene,
  { id, cents }: { id: string; cents: number },
): Promise<void> {
  const paid = await tx.paymentAllocation.findFirst({
    where: { installmentId: id, reversals: { none: {} } },
    orderBy: { createdAt: "desc" },
  });
  if (!paid) return;
  const amountCents = Math.min(cents, paid.amountCents);
  await service.reversePayment(
    {
      commandId: randomUUID(),
      paymentEntryId: paid.paymentEntryId,
      kind: "REFUND",
      occurredOn: new Date("2026-01-30"),
      refundMethod: "PIX",
      seenAvailableCents: paid.amountCents,
      allocations: [{ paymentAllocationId: paid.id, amountCents }],
    },
    now,
  );
}
