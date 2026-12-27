import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import { quoteSettlement, settlementKnownOn } from "@lazuli/domain";
import type { LedgerCharge, StudentLedger } from "@lazuli/validators";
import { ledgerPage, type Correction, type LedgerPage } from "../support/ledger-scenario.js";
import { now, reason, receive, scenario, type Scene } from "../support/restructure-scenario.js";

const contract = {
  lines: [
    ["2025-12-01", 30_037],
    ["2026-01-05", 30_000],
  ] as [string, number][],
  interestPct: 1.37,
  discountPct: 10,
  term: ["2025-11-01", "2026-12-31"] as [string, string],
};
const TODAY = "2026-01-30";
const NEW_DUE = "2026-03-20";
void after(() => db.$disconnect());

type Told = Pick<StudentLedger, "charges" | "enrollments" | "balances"> & {
  prices: [string, number[]][];
};
const LATER = [TODAY, "2026-02-10", "2026-04-01", "2026-09-30"];
const told = ({ charges, enrollments, balances, timelines }: StudentLedger): Told => ({
  charges,
  enrollments,
  balances,
  prices: Object.entries(timelines)
    .toSorted(([left], [right]) => left.localeCompare(right))
    .map(([id, timeline]) => [
      id,
      LATER.map((on) => quoteSettlement(settlementKnownOn(timeline, on)).settlementCents),
    ]),
});

async function agree(scene: Scene, id: string): Promise<void> {
  const request = {
    rows: [{ installmentId: id, reductionCents: 0, forgiveCharges: false }],
    newDueDate: NEW_DUE,
  };
  const { version } = await scene.service.previewTreatment(request, now);
  await scene.service.confirmTreatment(
    { ...request, version, commandId: randomUUID(), reason },
    { actorName: "Tratativa", now },
  );
}

/** Saving what the server previewed ends exactly there, and goes back and forth. */
async function assertSaves(page: LedgerPage, input: Correction): Promise<void> {
  const before = page.ledger;
  const { id, extra = {} } = input;
  const preview = await page.preview(input);
  assert.equal(preview.version, before.version);
  const reached = preview.charges.find((row) => row.id === id)!;
  await page.save(
    {
      enrollments: before.enrollments,
      charges: before.charges.map((row) => (row.id === id ? reached : row)),
    },
    extra,
  );
  assert.deepEqual(told(page.ledger), told(preview));
  const saved = page.ledger;
  const change = saved.changes.at(-1)!;
  assert.deepEqual(told(await page.revert(change.id)), told(before));
  assert.deepEqual(told(await page.revert(change.id)), told(saved));
}

const CHOICES = [
  undefined,
  { lateFeeCents: 350 },
  { interestCents: 123 },
  { interestCents: 0, lateFeeCents: 200 },
  { forgiveCharges: true },
] as const;
for (const [index, charges] of CHOICES.entries())
  void test(`a receipt with an agreement after it is corrected or removed as the server says, ${index}`, async () => {
    const corrections: ((receipt: LedgerCharge["receipts"][number]) => typeof receipt | null)[] = [
      () => null,
      (receipt) => ({ ...receipt, cents: 7_013 }),
      (receipt) => ({ ...receipt, cents: 12_500 }),
      (receipt) => ({ ...receipt, on: "2025-12-20" }),
      (receipt) => ({ ...receipt, on: "2026-01-19", cents: 9_001 }),
      (receipt) => ({ ...receipt, method: "CASH" }),
    ];
    for (const correct of corrections)
      await scenario(contract, async (scene) => {
        const [id] = scene.ids as [string];
        await receive(scene, {
          id,
          date: "2026-01-12",
          cents: 10_000,
          ...(charges && { charges }),
        });
        await agree(scene, id);
        const page = await ledgerPage(scene);
        const { receipts, settled } = page.charge(id);
        const corrected = correct(receipts[0]!);
        await assertSaves(page, {
          id,
          change: { receipts: corrected ? [corrected] : [], settled: corrected && settled },
        });
      });
  });

void test("one of two receipts is corrected and the other one stays on the books", async () => {
  await scenario(contract, async (scene) => {
    const [id] = scene.ids as [string];
    await receive(scene, { id, date: "2025-12-20", cents: 8_000 });
    await receive(scene, { id, date: "2026-01-12", cents: 5_000 });
    await agree(scene, id);
    const page = await ledgerPage(scene);
    const { receipts } = page.charge(id);
    const change = {
      receipts: receipts.map((row) => (row.cents === 8_000 ? { ...row, cents: 6_000 } : row)),
    };
    await assertSaves(page, { id, change });
    const { receipts: standing } = page.charge(id);
    assert.deepEqual(
      standing.map(({ cents }) => cents),
      [6_000, 5_000],
    );
  });
});

for (const cents of [10_000, 4_000])
  void test(`money given back keeps the receipt and what it was charged, ${cents}`, async () => {
    await scenario(contract, async (scene) => {
      const [id] = scene.ids as [string];
      const charges = { lateFeeCents: 350 };
      await receive(scene, { id, date: "2026-01-12", cents: 10_000, charges });
      await agree(scene, id);
      const page = await ledgerPage(scene);
      const [receipt] = page.charge(id).receipts;
      const refunds = [{ receiptId: receipt!.id, on: TODAY, method: "PIX", cents }];
      const change = { receipts: [{ ...receipt!, cents: 10_000 - cents }] };
      await assertSaves(page, { id, change, extra: { refunds } });
      const { timelines } = page.ledger;
      assert.equal(timelines[id]!.refunds.length, 1);
      assert.ok(timelines[id]!.chargeAdjustments.some(({ mark }) => mark === "lateFee"));
      assert.equal(
        await scene.tx.paymentReversal.count({
          where: { kind: "CANCELLATION", paymentEntry: { payerId: scene.payerId } },
        }),
        0,
      );
    });
  });

for (const lateFee of [undefined, 350, 900])
  void test(`a receipt taken back and entered again costs the same, late fee ${lateFee}`, async () => {
    await scenario(contract, async (scene) => {
      const page = await ledgerPage(scene);
      const [id] = scene.ids as [string];
      const before = page.ledger;
      const receipt = { id, on: "2026-01-12", cents: 10_000, ...(lateFee && { lateFee }) };
      await page.receive(receipt);
      const once = page.ledger;
      await assertSaves(page, { id, change: { receipts: [], settled: null } });
      assert.deepEqual(told(page.ledger), told(before));
      await page.receive(receipt);
      assert.deepEqual(told(page.ledger).balances, told(once).balances);
      assert.deepEqual(page.charge(id).settled, once.charges.find((row) => row.id === id)!.settled);
    });
  });
