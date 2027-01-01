import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import {
  accountOf,
  owedToday,
  withoutLastReceipt,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import type { ManualCharges, StudentLedger } from "@lazuli/validators";
import { ledgerPage, type LedgerPage } from "../support/ledger-scenario.js";
import {
  giveBack,
  now,
  pay,
  receive,
  scenario,
  type Scene,
} from "../support/restructure-scenario.js";

/**
 * A receipt with a typed late fee and interest that was cancelled, and the money entered again. The
 * version before the finance page only recorded the cancellation: what the receipt had charged or
 * discounted stayed on the installment, and is still there in the school's data.
 */
void after(() => db.$disconnect());

const DUE = "2025-12-15";
const FIRST = "2025-12-25";
const contract = {
  lines: [[DUE, 25_000]] as [string, number][],
  interestPct: 3,
  discountPct: 18,
};
const TYPED: ManualCharges = { lateFeeCents: 500, interestCents: 8 };

type Payment = { id: string; amountCents: number };
/** What the version before did: the cancellation alone. */
async function cancelAsBefore({ tx }: Scene, payment: Payment): Promise<void> {
  const { id, createdById } = await tx.paymentAllocation.findFirstOrThrow({
    where: { paymentEntryId: payment.id },
  });
  const commandId = randomUUID();
  await tx.paymentReversal.create({
    data: {
      commandId,
      commandFingerprint: commandId,
      paymentEntryId: payment.id,
      kind: "CANCELLATION",
      occurredOn: new Date(FIRST),
      amountCents: payment.amountCents,
      createdById: createdById!,
      allocations: { create: { paymentAllocationId: id, amountCents: payment.amountCents } },
    },
  });
}
const CANCELS = { "version before": cancelAsBefore, "this version": giveBack };

type Received = Parameters<LedgerPage["receive"]>[0];
type Again = Omit<Received, "id">;
const AGAIN: Record<string, Again> = {
  "as the school typed it": { on: "2025-12-17", cents: 25_508, lateFee: 500, answer: "fee" },
  "on the same day": { on: FIRST, cents: 25_508, lateFee: 500, answer: "fee" },
  "with another method": { on: FIRST, cents: 25_508, lateFee: 500, answer: "fee", method: "CASH" },
  "with another amount": { on: "2025-12-20", cents: 26_000, lateFee: 700, answer: "fee" },
  "without charges": { on: "2025-12-17", cents: 25_000, answer: "forgive" },
  "in time, with the discount": { on: "2025-12-10", cents: 20_500 },
  "in part": { on: "2025-12-17", cents: 10_000, answer: "open" },
};

const listed = async ({ service }: Scene, { studentId }: LedgerPage): Promise<number> => {
  const list = await service.installments({ view: "all", page: 1, pageSize: 25, studentId }, now);
  assert.ok("rows" in list);
  return list.rows[0]!.expectedAmountCents - list.rows[0]!.paidAmountCents;
};
/** What the page and the list say of the installment, whatever ids its receipts have. */
async function said(scene: Scene, page: LedgerPage): Promise<object> {
  const ledger: StudentLedger = await page.reload();
  const [late] = await scene.service.studentOverdueTotals({ studentIds: [page.studentId], now });
  const { receipts, settled, ...charge } = page.charge(scene.ids[0]!);
  return {
    charge: { ...charge, id: "", enrollmentId: "" },
    settled,
    receipts: receipts.map(({ on, cents, method }) => ({ on, cents, method })),
    balance: Object.values(ledger.balances),
    owed: owedToday(accountOf(ledger, page.charge(scene.ids[0]!)), ledger.today),
    listed: await listed(scene, page),
    overdue: late!.overdueCents,
  };
}

/** The same installment without the cancelled receipt, to compare with. */
async function neverReceived(again: Again | null): Promise<object> {
  let result: object = {};
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    if (again) await page.receive({ id: scene.ids[0]!, ...again });
    result = await said(scene, page);
  });
  return result;
}

const typedReceipt = (scene: Scene, charges = TYPED): Promise<Payment> =>
  receive(scene, { id: scene.ids[0]!, date: FIRST, cents: 25_508, charges });

for (const [version, cancel] of Object.entries(CANCELS)) {
  void test(`cancelled by ${version}, the installment is owed as if it was never received`, async () => {
    const expected = await neverReceived(null);
    await scenario(contract, async (scene) => {
      await cancel(scene, await typedReceipt(scene));
      assert.deepEqual(await said(scene, await ledgerPage(scene)), expected);
    });
  });

  for (const [how, again] of Object.entries(AGAIN))
    void test(`cancelled by ${version}, the money is entered again ${how}`, async () => {
      const expected = await neverReceived(again);
      await scenario(contract, async (scene) => {
        await cancel(scene, await typedReceipt(scene));
        const page = await ledgerPage(scene);
        await page.receive({ id: scene.ids[0]!, ...again });
        assert.deepEqual(await said(scene, page), expected);
      });
    });

  void test(`cancelled twice by ${version}, it can still be received`, async () => {
    const again = AGAIN["as the school typed it"]!;
    const expected = await neverReceived(again);
    await scenario(contract, async (scene) => {
      await cancel(scene, await typedReceipt(scene));
      await cancel(scene, await typedReceipt(scene, { lateFeeCents: 400, interestCents: 108 }));
      const page = await ledgerPage(scene);
      await page.receive({ id: scene.ids[0]!, ...again });
      assert.deepEqual(await said(scene, page), expected);
    });
  });

  void test(`cancelled by ${version} and then "entered by mistake" on the page`, async () => {
    const nothing = await neverReceived(null);
    const again = AGAIN["as the school typed it"]!;
    const expected = await neverReceived(again);
    await scenario(contract, async (scene) => {
      const id = scene.ids[0]!;
      await cancel(scene, await typedReceipt(scene));
      const page = await ledgerPage(scene);
      for (let turn = 0; turn < 2; turn += 1) {
        await page.receive({ id, ...again });
        const { enrollments, charges } = withoutLastReceipt<LedgerFacts>(page.ledger, id);
        await page.save({
          enrollments,
          charges: charges.map((row) => ({ ...row, extended: row.extended ?? null })),
        });
        assert.deepEqual(await said(scene, page), nothing);
      }
      await page.receive({ id, ...again });
      assert.deepEqual(await said(scene, page), expected);
    });
  });
}

void test("a discount left by a cancelled receipt no longer lowers what is owed", async () => {
  const nothing = await neverReceived(null);
  await scenario(contract, async (scene) => {
    const id = scene.ids[0]!;
    await cancelAsBefore(scene, await receive(scene, { id, date: "2025-12-10", cents: 20_500 }));
    const page = await ledgerPage(scene);
    assert.deepEqual(await said(scene, page), nothing);
    // Late, and with the discount no longer earned: it does not come back with the new money.
    await page.receive({ id, on: "2025-12-17", cents: 20_500, answer: "open" });
    assert.deepEqual(
      await said(scene, page),
      await neverReceived({ on: "2025-12-17", cents: 20_500, answer: "open" }),
    );
  });
});

void test("one received again by the version before, with that discount, stays settled", async () => {
  await scenario(contract, async (scene) => {
    const id = scene.ids[0]!;
    await cancelAsBefore(scene, await receive(scene, { id, date: "2025-12-10", cents: 20_500 }));
    await pay(scene, { id, date: "2025-12-10", cents: 20_500 });
    const page = await ledgerPage(scene);
    assert.equal(await listed(scene, page), 0);
    assert.deepEqual(page.ledger.balances, { [id]: 0 });
    // Any change of the student holds the installments, and must leave this one as it is.
    await page.change(id, { description: "Mensalidade" });
    assert.equal(await listed(scene, page), 0);
  });
});

void test("every list says the same of the installment", async () => {
  await scenario(contract, async (scene) => {
    const { tx, service, contractId, ids } = scene;
    await cancelAsBefore(scene, await typedReceipt(scene));
    const { studentId } = await tx.contract.update({
      where: { id: contractId },
      data: { commandId: randomUUID() },
      select: { studentId: true },
    });
    const { rows } = await service.overdueList(now);
    const late = rows.find(({ installmentId }) => installmentId === ids[0])!;
    assert.equal(late.ledger.collectibleRemainingCents, 25_000);
    for (const status of [undefined, "INADIMPLENTE"] as const) {
      const contracts = await service.listContracts({ page: 1, studentId, status, now });
      assert.equal(contracts.rows[0]!.financialSummary.overdueCents, 25_000);
    }
    const { orders, calendar } = await service.readContract(contractId, now);
    const [line] = orders[0]!.installments;
    assert.deepEqual([line!.paidCents, line!.balanceCents, line!.status], [0, 25_000, "OVERDUE"]);
    assert.deepEqual([calendar[0]!.paidCents, calendar[0]!.balanceCents], [0, 25_000]);
  });
});
