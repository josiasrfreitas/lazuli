import assert from "node:assert/strict";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import {
  accountOf,
  expectedOn,
  owedToday,
  withoutLastReceipt,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import { ledgerPage, type LedgerPage } from "../support/ledger-scenario.js";
import { giveBack, now, pay, scenario, type Scene } from "../support/restructure-scenario.js";

/**
 * The import wrote what was missing between an installment and the money received for it as a
 * discount or a correction of the installment itself, without saying that it was of that receipt.
 */
void after(() => db.$disconnect());

const DUE = "2025-12-15";
const PAID_ON = "2025-12-17";
const ON = "2026-01-27";
const contract = { lines: [[DUE, 25_000]] as [string, number][], interestPct: 3, discountPct: 12 };
const REASONS = [
  "Conciliação da parcela quitada pelo valor registrado na origem.",
  "Conciliação de mensalidade quitada pelo valor registrado na origem (planilha · linha 1).",
];

type Imported = { cents: number; reason?: string };
async function imported(scene: Scene, { cents, reason = REASONS[0]! }: Imported): Promise<void> {
  const id = scene.ids[0]!;
  await pay(scene, { id, date: PAID_ON, cents });
  await scene.tx.installmentAdjustment.create({
    data: {
      installmentId: id,
      type: cents < 25_000 ? "DISCOUNT" : "CORRECTION",
      amountCents: cents - 25_000,
      reason,
      effectiveDate: new Date(PAID_ON),
    },
  });
}

/** What the page offers for that day: with charges, without them and with the discount. */
function offered({ ledger, charge }: LedgerPage, id: string): object {
  const { base, punctual, total } = expectedOn(accountOf(ledger, charge(id)), ON);
  return { withFees: total, withoutFees: base, withDiscount: base - punctual };
}
const listed = async ({ service }: Scene, { studentId }: LedgerPage): Promise<number> => {
  const list = await service.installments({ view: "all", page: 1, pageSize: 25, studentId }, now);
  assert.ok("rows" in list);
  return list.rows[0]!.expectedAmountCents - list.rows[0]!.paidAmountCents;
};
const NEVER_RECEIVED = { withFees: 26_075, withoutFees: 25_000, withDiscount: 22_000 };

async function takeOut(page: LedgerPage, id: string): Promise<void> {
  const { enrollments, charges } = withoutLastReceipt<LedgerFacts>(page.ledger, id);
  await page.save({
    enrollments,
    charges: charges.map((row) => ({ ...row, extended: row.extended ?? null })),
  });
}

for (const reason of REASONS)
  for (const cents of [21_000, 22_000, 26_000])
    void test(`${cents} imported and taken out on the page owes the full price: ${reason}`, async () => {
      await scenario(contract, async (scene) => {
        const id = scene.ids[0]!;
        await imported(scene, { cents, reason });
        const page = await ledgerPage(scene);
        assert.equal(await listed(scene, page), 0);
        await takeOut(page, id);
        assert.deepEqual(offered(page, id), NEVER_RECEIVED);
        await page.reload();
        assert.deepEqual(offered(page, id), NEVER_RECEIVED);
        assert.equal(await listed(scene, page), 25_000);
        const { studentId } = page;
        const [late] = await scene.service.studentOverdueTotals({ studentIds: [studentId], now });
        assert.equal(
          late!.overdueCents,
          owedToday(accountOf(page.ledger, page.charge(id)), page.ledger.today),
        );
      });
    });

void test("cancelled on the installment list, it owes the full price", async () => {
  await scenario(contract, async (scene) => {
    const id = scene.ids[0]!;
    await imported(scene, { cents: 22_000 });
    const { id: paymentId } = await scene.tx.paymentEntry.findFirstOrThrow({
      where: { allocations: { some: { installmentId: id } } },
    });
    await giveBack(scene, { id: paymentId, amountCents: 22_000 });
    const page = await ledgerPage(scene);
    assert.deepEqual(offered(page, id), NEVER_RECEIVED);
    assert.equal(await listed(scene, page), 25_000);
  });
});

for (const cents of [21_000, 22_000, 26_000])
  void test(`${cents} imported, taken out and undone, twice, always says the same`, async () => {
    await scenario(contract, async (scene) => {
      const id = scene.ids[0]!;
      await imported(scene, { cents });
      const page = await ledgerPage(scene);
      const before = page.charge(id);
      for (let turn = 0; turn < 2; turn += 1) {
        await takeOut(page, id);
        assert.deepEqual(offered(page, id), NEVER_RECEIVED);
        await page.revert(page.ledger.changes.at(-1)!.id);
        assert.deepEqual(page.charge(id), before);
        assert.equal(await listed(scene, page), 0);
      }
    });
  });

void test("raised by hand to the same amount, undoing keeps what was typed", async () => {
  await scenario(contract, async (scene) => {
    const id = scene.ids[0]!;
    await imported(scene, { cents: 26_000 });
    const page = await ledgerPage(scene);
    await takeOut(page, id);
    await page.change(id, { cents: 26_000 });
    await page.receive({ id, on: PAID_ON, cents: 26_000, answer: "forgive" });
    await takeOut(page, id);
    await page.revert(page.ledger.changes.at(-1)!.id);
    assert.equal(page.charge(id).cents, 26_000);
    await takeOut(page, id);
    assert.equal(page.charge(id).cents, 26_000);
  });
});

void test("a discount without a reason still counts once its receipt is cancelled", async () => {
  await scenario(contract, async (scene) => {
    const id = scene.ids[0]!;
    await pay(scene, { id, date: PAID_ON, cents: 22_000 });
    await scene.tx.installmentAdjustment.create({
      data: { installmentId: id, type: "DISCOUNT", amountCents: -3_000 },
    });
    const { id: paymentId } = await scene.tx.paymentEntry.findFirstOrThrow({
      where: { allocations: { some: { installmentId: id } } },
    });
    await giveBack(scene, { id: paymentId, amountCents: 22_000 });
    const page = await ledgerPage(scene);
    assert.equal(await listed(scene, page), 22_000);
    assert.equal(page.charge(id).own.discount, 3_000);
  });
});

void test("the preview of taking it out says the full price", async () => {
  await scenario(contract, async (scene) => {
    const id = scene.ids[0]!;
    await imported(scene, { cents: 22_000 });
    const page = await ledgerPage(scene);
    const seen = await page.preview({ id, change: { receipts: [], settled: null } });
    const charge = seen.charges.find((row) => row.id === id)!;
    await takeOut(page, id);
    assert.deepEqual({ ...charge, own: page.charge(id).own }, page.charge(id));
    assert.deepEqual(charge.own, page.charge(id).own);
  });
});

void test("taken out, it is received again for what the page offers", async () => {
  await scenario(contract, async (scene) => {
    const id = scene.ids[0]!;
    await imported(scene, { cents: 22_000 });
    const page = await ledgerPage(scene);
    await takeOut(page, id);
    await page.receive({ id, on: ON, cents: 26_075 });
    assert.equal(await listed(scene, page), 0);
    await takeOut(page, id);
    assert.deepEqual(offered(page, id), NEVER_RECEIVED);
  });
});

void test("while the imported receipt stands, a change on the installment keeps it settled", async () => {
  await scenario(contract, async (scene) => {
    const id = scene.ids[0]!;
    await imported(scene, { cents: 22_000 });
    const page = await ledgerPage(scene);
    await page.change(id, { description: "Mensalidade" });
    assert.equal(await listed(scene, page), 0);
  });
});

for (const isOut of [true, false])
  for (const discount of isOut ? [0, 1_000, 5_000] : [0, 1_000])
    void test(`the imported discount becomes ${discount} on the page, ${isOut ? "without" : "with"} its receipt`, async () => {
      await scenario(contract, async (scene) => {
        const id = scene.ids[0]!;
        // The same entry in other words is a discount of the installment, and stays without money.
        await imported(scene, {
          cents: 22_000,
          reason: isOut ? "Combinado com a família" : REASONS[0]!,
        });
        const page = await ledgerPage(scene);
        if (isOut) await takeOut(page, id);
        assert.equal(page.charge(id).own.discount, 3_000);
        const paid = isOut ? 0 : 22_000;
        await page.change(id, {
          own: discount === 0 ? {} : { ...page.charge(id).own, discount },
          ...(discount > 3_000 && { discountTitle: "Acerto" }),
          ...(!isOut && { settled: { ...page.charge(id).settled!, pending: 0 } }),
        });
        assert.equal(page.charge(id).own.discount ?? 0, discount);
        assert.equal(await listed(scene, page), 25_000 - discount - paid);
      });
    });
