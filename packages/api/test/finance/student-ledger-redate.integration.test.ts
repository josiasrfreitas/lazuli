import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import { accountOf, editCharge, expectedOn, type LedgerFacts } from "@lazuli/domain/student-ledger";
import type { StudentLedger } from "@lazuli/validators";
import { assertSaves, pricesOf } from "../support/ledger-saves.js";
import { ledgerPage, type LedgerPage } from "../support/ledger-scenario.js";
import { now, scenario, type Scene } from "../support/restructure-scenario.js";

void after(() => db.$disconnect());
const TODAY = "2026-01-30";
const LATE_FEE = 500;
type Receipt = { on: string; cents: number; fee?: boolean; back?: number };

/** R$ 300, a late fee of R$ 5 or none, interest of R$ 6 a month and R$ 30 off when paid on time. */
const run = (
  { due, lateFee, others = [] }: { due: string; lateFee: number; others?: [string, number][] },
  work: (page: LedgerPage, row: { id: string; scene: Scene }) => Promise<void>,
): Promise<void> =>
  scenario(
    {
      lines: [[due, 30_000], ...others],
      interestPct: 2,
      discountPct: 10,
      term: ["2025-12-01", "2026-12-31"],
    },
    async (scene) => {
      const id = scene.ids[0]!;
      const page = await ledgerPage(scene);
      await page.change(id, { own: { ...page.charge(id).own, lateFee } });
      await work(page, { id, scene });
    },
  );
const feeOf = (receipts: Receipt[]): number => (receipts.some(({ fee }) => fee) ? LATE_FEE : 0);
const totalOf = (ledger: LedgerFacts, { id, on = TODAY }: { id: string; on?: string }): number =>
  expectedOn(
    accountOf(
      ledger,
      ledger.charges.find((row) => row.id === id)!,
    ),
    on,
  ).total;

async function receiveAll(
  page: LedgerPage,
  { id, receipts }: { id: string; receipts: Receipt[] },
): Promise<void> {
  for (const { on, cents, fee } of receipts)
    await page.receive({ id, on, cents, ...(fee ? { lateFee: LATE_FEE } : { answer: "open" }) });
}
const refundsOf = (
  page: LedgerPage,
  { id, receipts }: { id: string; receipts: Receipt[] },
): { receiptId: string; on: string; method: "PIX"; cents: number }[] =>
  receipts.flatMap(({ back }, index) =>
    back
      ? [
          {
            receiptId: page.charge(id).receipts[index]!.id,
            on: TODAY,
            method: "PIX" as const,
            cents: back,
          },
        ]
      : [],
  );
/** What the page shows after the money goes back. */
async function returned(
  page: LedgerPage,
  { id, receipts }: { id: string; receipts: Receipt[] },
): Promise<{ after: StudentLedger; extra: { refunds: ReturnType<typeof refundsOf> } }> {
  const refunds = refundsOf(page, { id, receipts });
  const left = page.charge(id).receipts.map((row, index) => ({
    ...row,
    cents: row.cents - (receipts[index]!.back ?? 0),
  }));
  const extra = { refunds };
  return { after: await page.preview({ id, change: { receipts: left }, extra }), extra };
}

const CASES: { name: string; receipts: Receipt[]; due: string; total: number }[] = [
  {
    name: "one of two receipts given back",
    receipts: [
      { on: "2026-01-15", cents: 10_000 },
      { on: "2026-01-22", cents: 5_000, back: 5_000 },
    ],
    due: "2026-04-20",
    total: 17_000,
  },
  {
    name: "the only receipt given back, with its late fee",
    receipts: [{ on: "2026-01-20", cents: 30_900, fee: true, back: 30_900 }],
    due: "2026-04-20",
    total: 27_000,
  },
  {
    name: "a receipt given back in part",
    receipts: [{ on: "2026-01-20", cents: 30_900, fee: true, back: 20_900 }],
    due: "2026-04-20",
    total: 17_000,
  },
  {
    // R$ 1 of interest until the 15th, and R$ 201 for 15 more days.
    name: "one of two given back, and still overdue by the right date",
    receipts: [
      { on: "2026-01-15", cents: 10_000 },
      { on: "2026-01-22", cents: 5_000, back: 5_000 },
    ],
    due: "2026-01-10",
    total: 20_301,
  },
  {
    // R$ 300 for the 20 days since the 10th.
    name: "all given back, and still overdue by the right date",
    receipts: [{ on: "2026-01-20", cents: 30_400, back: 30_400 }],
    due: "2026-01-10",
    total: 30_400,
  },
];
for (const { name, receipts, due, total } of CASES)
  void test(`the right date after a refund charges what it always would have: ${name}`, async () => {
    let twin: object[] = [];
    await run({ due, lateFee: feeOf(receipts) }, async (page, { id }) => {
      const kept = receipts
        .map(({ on, cents, back = 0 }) => ({ on, cents: cents - back }))
        .filter(({ cents }) => cents > 0);
      await receiveAll(page, { id, receipts: kept });
      assert.equal(totalOf(page.ledger, { id }), total);
      twin = pricesOf(page.ledger).map((row) => ({ ...row, id: "" }));
    });
    for (const together of [true, false])
      await run({ due: "2025-12-31", lateFee: feeOf(receipts) }, async (page, { id }) => {
        await receiveAll(page, { id, receipts });
        const { after: given, extra } = await returned(page, { id, receipts });
        if (!together) await assertSaves(page, { ...given, extra });
        const { ledger } = editCharge(together ? given : page.ledger, {
          id,
          fields: { due },
          reading: "wrong",
          today: TODAY,
        });
        assert.equal(totalOf(ledger, { id }), total);
        await assertSaves(page, { ...ledger, extra: together ? extra : {} });
        assert.equal(totalOf(page.ledger, { id }), total);
        assert.deepEqual(
          pricesOf(page.ledger).map((row) => ({ ...row, id: "" })),
          twin,
        );
      });
  });

void test("more time after a refund keeps what the delay cost until then", async () => {
  await run({ due: "2025-12-31", lateFee: LATE_FEE }, async (page, { id }) => {
    const receipts = [{ on: "2026-01-20", cents: 30_900, fee: true, back: 30_900 }];
    await receiveAll(page, { id, receipts });
    const { after: given, extra } = await returned(page, { id, receipts });
    const { ledger } = editCharge(given, {
      id,
      fields: { due: "2026-04-20" },
      reading: "more",
      today: TODAY,
    });
    await assertSaves(page, { ...ledger, extra });
    assert.equal(totalOf(page.ledger, { id }), 30_900);
  });
});

void test("a short receipt that covers all by the right date leaves the rest as credit", async () => {
  await run({ due: "2025-12-31", lateFee: 0 }, async (page, { id }) => {
    await receiveAll(page, { id, receipts: [{ on: "2026-01-20", cents: 29_000 }] });
    assert.equal(totalOf(page.ledger, { id }), 1_409);
    const { ledger, surplus } = editCharge(page.ledger, {
      id,
      fields: { due: "2026-04-20" },
      reading: "wrong",
      today: TODAY,
    });
    assert.equal(surplus, 2_000);
    await assertSaves(page, ledger);
    assert.equal(totalOf(page.ledger, { id }), 0);
    assert.equal(page.charge(id).settled!.punctual, 3_000);
    assert.deepEqual(page.ledger.enrollments[0]!.credits, [{ from: id, cents: 2_000 }]);
  });
});

const PART_BACK: { back: number; total: number; credit: number }[] = [
  { back: 900, total: 0, credit: 3_000 },
  { back: 3_900, total: 0, credit: 0 },
  { back: 5_900, total: 2_000, credit: 0 },
];
for (const { back, total, credit } of PART_BACK)
  void test(`the right date after ${back} cents went back leaves ${total} to pay and ${credit} of credit`, async () => {
    for (const together of [true, false])
      await run({ due: "2025-12-31", lateFee: LATE_FEE }, async (page, { id }) => {
        const receipts = [{ on: "2026-01-20", cents: 30_900, fee: true, back }];
        await receiveAll(page, { id, receipts });
        const { after: given, extra } = await returned(page, { id, receipts });
        if (!together) await assertSaves(page, { ...given, extra });
        const { ledger, surplus } = editCharge(together ? given : page.ledger, {
          id,
          fields: { due: "2026-04-20" },
          reading: "wrong",
          today: TODAY,
        });
        assert.equal(surplus, credit);
        await assertSaves(page, { ...ledger, extra: together ? extra : {} });
        assert.equal(totalOf(page.ledger, { id }), total);
        assert.deepEqual(
          page.ledger.enrollments[0]!.credits,
          credit > 0 ? [{ from: id, cents: credit }] : [],
        );
      });
  });

void test("the credit left by a refund and a corrected date is used once", async () => {
  const others: [string, number][] = [
    ["2026-05-20", 30_000],
    ["2026-06-20", 30_000],
  ];
  await run({ due: "2025-12-31", lateFee: LATE_FEE, others }, async (page, { id, scene }) => {
    const receipts = [{ on: "2026-01-20", cents: 30_900, fee: true, back: 900 }];
    await receiveAll(page, { id, receipts });
    const { after: given, extra } = await returned(page, { id, receipts });
    const fields = { due: "2026-04-20" };
    const redated = editCharge(given, { id, fields, reading: "wrong", today: TODAY });
    await assertSaves(page, { ...redated.ledger, extra });
    const spentOn = (target: string, from: LedgerFacts): LedgerFacts => ({
      ...from,
      enrollments: from.enrollments.map((row) => ({ ...row, credits: [] })),
      charges: from.charges.map((row) =>
        row.id === target ? { ...row, credits: [{ from: id, cents: 3_000 }] } : row,
      ),
    });
    const [, may, june] = scene.ids as [string, string, string];
    const before = totalOf(page.ledger, { id: may, on: "2026-05-25" });
    await assertSaves(page, spentOn(may, page.ledger));
    assert.ok(totalOf(page.ledger, { id: may, on: "2026-05-25" }) <= before - 3_000);
    assert.deepEqual(page.ledger.enrollments[0]!.credits, []);
    await assert.rejects(
      page.save(spentOn(june, page.ledger) as StudentLedger),
      /crédito dado a outras cobranças é maior/u,
    );
  });
});

void test("money given back in the older window also becomes credit with the right date", async () => {
  await run(
    { due: "2025-12-31", lateFee: LATE_FEE },
    async (page, { id, scene: { tx, service } }) => {
      await receiveAll(page, { id, receipts: [{ on: "2026-01-20", cents: 30_900, fee: true }] });
      const paid = await tx.paymentAllocation.findFirstOrThrow({ where: { installmentId: id } });
      await service.reversePayment(
        {
          commandId: randomUUID(),
          paymentEntryId: paid.paymentEntryId,
          kind: "REFUND",
          occurredOn: new Date(TODAY),
          refundMethod: "PIX",
          seenAvailableCents: paid.amountCents,
          allocations: [{ paymentAllocationId: paid.id, amountCents: 900 }],
        },
        now,
      );
      await page.reload();
      const fields = { due: "2026-04-20" };
      const { ledger, surplus } = editCharge(page.ledger, {
        id,
        fields,
        reading: "wrong",
        today: TODAY,
      });
      assert.equal(surplus, 3_000);
      await assertSaves(page, ledger);
      assert.deepEqual(page.ledger.enrollments[0]!.credits, [{ from: id, cents: 3_000 }]);
    },
  );
});

void test("new terms for the whole contract leave what is already paid as it was", async () => {
  const others: [string, number][] = [["2026-05-20", 30_000]];
  await run({ due: "2025-12-31", lateFee: LATE_FEE, others }, async (page, { id, scene }) => {
    await receiveAll(page, { id, receipts: [{ on: "2026-01-20", cents: 30_900, fee: true }] });
    const { settled, receipts, cents, due } = page.charge(id);
    const next = scene.ids[1]!;
    const later = totalOf(page.ledger, { id: next, on: "2026-06-20" });
    await scene.confirm([
      {
        type: "SET_TERMS",
        scope: "ALL",
        terms: { fixedLateFeeCents: 2_000, interestRatePctMonthly: 4, punctualityDiscountPct: 5 },
      },
    ]);
    await page.reload();
    const paid = page.charge(id);
    assert.deepEqual(
      { settled: paid.settled, receipts: paid.receipts, cents: paid.cents, due: paid.due },
      { settled, receipts, cents, due },
    );
    assert.equal(totalOf(page.ledger, { id }), 0);
    assert.ok(totalOf(page.ledger, { id: next, on: "2026-06-20" }) > later);
  });
});
