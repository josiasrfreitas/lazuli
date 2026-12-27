import assert from "node:assert/strict";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import { accountOf, editCharge, expectedOn, type LedgerFacts } from "@lazuli/domain/student-ledger";
import type { StudentLedger } from "@lazuli/validators";
import { assertSaves, pricesOf } from "../support/ledger-saves.js";
import { ledgerPage, type LedgerPage } from "../support/ledger-scenario.js";
import { scenario } from "../support/restructure-scenario.js";

void after(() => db.$disconnect());
const TODAY = "2026-01-30";
const LATE_FEE = 500;
type Receipt = { on: string; cents: number; fee?: boolean; back?: number };

/** R$ 300, a late fee of R$ 5 or none, interest of R$ 6 a month and R$ 30 off when paid on time. */
const run = (
  { due, lateFee }: { due: string; lateFee: number },
  work: (page: LedgerPage, id: string) => Promise<void>,
): Promise<void> =>
  scenario(
    {
      lines: [[due, 30_000]],
      interestPct: 2,
      discountPct: 10,
      term: ["2025-12-01", "2026-12-31"],
    },
    async (scene) => {
      const id = scene.ids[0]!;
      const page = await ledgerPage(scene);
      await page.change(id, { own: { ...page.charge(id).own, lateFee } });
      await work(page, id);
    },
  );
const feeOf = (receipts: Receipt[]): number => (receipts.some(({ fee }) => fee) ? LATE_FEE : 0);
const totalOf = (ledger: LedgerFacts, id: string, on = TODAY): number =>
  expectedOn(
    accountOf(
      ledger,
      ledger.charges.find((row) => row.id === id)!,
    ),
    on,
  ).total;

async function receiveAll(page: LedgerPage, id: string, receipts: Receipt[]): Promise<void> {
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
    await run({ due, lateFee: feeOf(receipts) }, async (page, id) => {
      const kept = receipts
        .map(({ on, cents, back = 0 }) => ({ on, cents: cents - back }))
        .filter(({ cents }) => cents > 0);
      await receiveAll(page, id, kept);
      assert.equal(totalOf(page.ledger, id), total);
      twin = pricesOf(page.ledger).map((row) => ({ ...row, id: "" }));
    });
    for (const together of [true, false])
      await run({ due: "2025-12-31", lateFee: feeOf(receipts) }, async (page, id) => {
        await receiveAll(page, id, receipts);
        const { after: given, extra } = await returned(page, { id, receipts });
        if (!together) await assertSaves(page, given, extra);
        const { ledger } = editCharge(together ? given : page.ledger, {
          id,
          fields: { due },
          reading: "wrong",
          today: TODAY,
        });
        assert.equal(totalOf(ledger, id), total);
        await assertSaves(page, ledger, together ? extra : {});
        assert.equal(totalOf(page.ledger, id), total);
        assert.deepEqual(
          pricesOf(page.ledger).map((row) => ({ ...row, id: "" })),
          twin,
        );
      });
  });

void test("more time after a refund keeps what the delay cost until then", async () => {
  await run({ due: "2025-12-31", lateFee: LATE_FEE }, async (page, id) => {
    const receipts = [{ on: "2026-01-20", cents: 30_900, fee: true, back: 30_900 }];
    await receiveAll(page, id, receipts);
    const { after: given, extra } = await returned(page, { id, receipts });
    const { ledger } = editCharge(given, {
      id,
      fields: { due: "2026-04-20" },
      reading: "more",
      today: TODAY,
    });
    await assertSaves(page, ledger, extra);
    assert.equal(totalOf(page.ledger, id), 30_900);
  });
});

void test("a short receipt that covers all by the right date leaves the rest as credit", async () => {
  await run({ due: "2025-12-31", lateFee: 0 }, async (page, id) => {
    await receiveAll(page, id, [{ on: "2026-01-20", cents: 29_000 }]);
    assert.equal(totalOf(page.ledger, id), 1_409);
    const { ledger, surplus } = editCharge(page.ledger, {
      id,
      fields: { due: "2026-04-20" },
      reading: "wrong",
      today: TODAY,
    });
    assert.equal(surplus, 2_000);
    await assertSaves(page, ledger);
    assert.equal(totalOf(page.ledger, id), 0);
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
      await run({ due: "2025-12-31", lateFee: LATE_FEE }, async (page, id) => {
        const receipts = [{ on: "2026-01-20", cents: 30_900, fee: true, back }];
        await receiveAll(page, id, receipts);
        const { after: given, extra } = await returned(page, { id, receipts });
        if (!together) await assertSaves(page, given, extra);
        const { ledger, surplus } = editCharge(together ? given : page.ledger, {
          id,
          fields: { due: "2026-04-20" },
          reading: "wrong",
          today: TODAY,
        });
        assert.equal(surplus, credit);
        await assertSaves(page, ledger, together ? extra : {});
        assert.equal(totalOf(page.ledger, id), total);
        assert.deepEqual(
          page.ledger.enrollments[0]!.credits,
          credit > 0 ? [{ from: id, cents: credit }] : [],
        );
      });
  });
