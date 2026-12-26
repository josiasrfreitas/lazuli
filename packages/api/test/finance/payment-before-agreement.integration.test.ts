import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, describe, it } from "node:test";
import { db } from "@lazuli/db";
import type { ManualCharges } from "@lazuli/validators";
import { finance } from "../../src/finance/index.js";
import { ADMIN } from "../support/finance-test-support.js";
import {
  PAYMENT_NOW,
  cleanPaymentOperations,
  confirmPaymentCommand,
  paymentCommand,
  paymentFixture,
} from "../support/payment-operation.js";

const PREFIX = "Payment before agreement ";
const AGREED_AT = new Date("2026-02-10T12:00:00Z");
const REASON = "A família já havia pago antes do acordo";
type Item = Awaited<ReturnType<typeof paymentFixture>>;

void after(async () => {
  const contract = { payer: { name: { startsWith: PREFIX } } };
  await db.installmentAgreement.deleteMany({ where: { installment: { order: { contract } } } });
  await db.paymentReversalAllocation.deleteMany({
    where: { allocation: { paymentEntry: contract } },
  });
  await db.paymentReversal.deleteMany({ where: { paymentEntry: contract } });
  await db.contractRestructure.deleteMany({ where: { contract } });
  await cleanPaymentOperations(PREFIX);
  await db.$disconnect();
});

/** R$ 1.000,00 due 31/01/2026, 2% a month, 20% for punctuality; agreed on 10/02. */
async function negotiate(
  item: Item,
  terms: { now?: Date; newDueDate?: string; reductionCents?: number } = {},
): Promise<string> {
  const { now = AGREED_AT, newDueDate = "2026-02-20", reductionCents = 500 } = terms;
  const request = {
    rows: [{ installmentId: item.installmentId, reductionCents, forgiveCharges: false }],
    newDueDate,
  };
  const { version } = await finance(db, ADMIN.id).previewTreatment(request, now);
  const commandId = randomUUID();
  await db.$transaction((tx) =>
    finance(tx, ADMIN.id).confirmTreatment(
      { ...request, version, commandId, reason: "Prazo combinado" },
      { actorName: ADMIN.name, now },
    ),
  );
  const row = await db.installmentAgreement.findFirstOrThrow({ where: { commandId } });
  return row.id;
}
const undo = (agreementId: string): Promise<{ installmentId: string; undone: boolean }> =>
  db.$transaction((tx) =>
    finance(tx, ADMIN.id).undoTreatment(
      { agreementId, reason: REASON },
      { actorName: ADMIN.name, now: PAYMENT_NOW },
    ),
  );
async function pay(
  item: Item,
  input: { date: string; amountCents?: number; charges?: ManualCharges },
): Promise<{ id: string; amountCents: number }> {
  const [entry] = await confirmPaymentCommand(await paymentCommand({ ...item, ...input }));
  assert.ok(entry);
  return entry;
}
async function cancel(
  payment: { id: string; amountCents: number },
  amountCents = payment.amountCents,
): Promise<void> {
  const allocation = await db.paymentAllocation.findFirstOrThrow({
    where: { paymentEntryId: payment.id },
  });
  await db.$transaction((tx) =>
    finance(tx, ADMIN.id).reversePayment(
      {
        commandId: randomUUID(),
        paymentEntryId: payment.id,
        kind: "CANCELLATION",
        reason: "Data errada",
        seenAvailableCents: payment.amountCents,
        allocations: [{ paymentAllocationId: allocation.id, amountCents }],
      },
      PAYMENT_NOW,
    ),
  );
}
/** What the receivables list says is still owed. */
async function recordedBalance(item: Item): Promise<number> {
  const list = await finance(db, ADMIN.id).installments(
    { view: "all", page: 1, pageSize: 50, search: PREFIX },
    PAYMENT_NOW,
  );
  assert.ok("rows" in list);
  const row = list.rows.find((entry) => entry.installmentId === item.installmentId);
  assert.ok(row);
  return row.expectedAmountCents - row.paidAmountCents;
}
type Preview = Awaited<ReturnType<ReturnType<typeof finance>["previewPayments"]>>[number];
async function preview(
  item: Item,
  { date, amountCents }: { date: string; amountCents?: number },
): Promise<Preview> {
  const [row] = await finance(db, ADMIN.id).previewPayments(
    {
      date,
      items: [
        {
          installmentId: item.installmentId,
          ...(amountCents === undefined ? {} : { amountCents }),
        },
      ],
    },
    PAYMENT_NOW,
  );
  assert.ok(row);
  return row;
}
const settlementOn = async (item: Item, date: string): Promise<number | undefined> => {
  const row = await preview(item, { date });
  return row.line?.quote.settlementCents;
};

void describe("payment dated before a later negotiation", () => {
  void it("settles by the interest of its own date and leaves nothing owed afterwards", async () => {
    const item = await paymentFixture(PREFIX);
    await negotiate(item);
    const quoted = await preview(item, { date: "2026-02-05" });
    // Five days late: 333 of interest; the agreement of 10/02 had not happened yet.
    assert.equal(quoted.line?.quote.settlementCents, 100_333);
    assert.equal(quoted.agreementDate, "2026-02-10");
    assert.equal(quoted.line?.later?.balanceCents, 0);
    await pay(item, { date: "2026-02-05" });
    assert.equal(await recordedBalance(item), 0);
    assert.equal(await settlementOn(item, "2026-03-31"), 0);
  });

  void it("still grants the punctuality discount to a payment made before the due date", async () => {
    const item = await paymentFixture(PREFIX);
    await negotiate(item);
    const entry = await pay(item, { date: "2026-01-30" });
    assert.equal(entry.amountCents, 80_000);
    assert.equal(await recordedBalance(item), 0);
  });

  void it("keeps charging a partial payment by the real dates", async () => {
    const item = await paymentFixture(PREFIX);
    await negotiate(item);
    const quoted = await preview(item, { date: "2026-02-05", amountCents: 20_000 });
    assert.equal(quoted.line?.quote.remainingCents, 80_333);
    assert.equal(quoted.line?.later?.balanceCents, 80_333);
    await pay(item, { date: "2026-02-05", amountCents: 20_000 });
    assert.equal(await recordedBalance(item), 80_333);
    // Suspended until 20/02, then five days on 80,333 with the earlier fraction: 268 cents.
    assert.equal(await settlementOn(item, "2026-02-25"), 80_601);
  });

  void it("gives the agreement its full effect back when that payment is cancelled", async () => {
    const item = await paymentFixture(PREFIX);
    await negotiate(item);
    await cancel(await pay(item, { date: "2026-02-05", amountCents: 20_000 }));
    // 100,000 + 667 of interest - 500 forgiven.
    assert.equal(await recordedBalance(item), 100_167);
    assert.equal(await settlementOn(item, "2026-02-20"), 100_167);
  });

  void it("accepts the real date after a receipt with waived charges was cancelled", async () => {
    const item = await paymentFixture(PREFIX);
    const wrong = await pay(item, { date: "2026-02-15", charges: { forgiveCharges: true } });
    assert.equal(wrong.amountCents, 100_000);
    await cancel(wrong);
    const right = await pay(item, { date: "2026-02-05" });
    assert.equal(right.amountCents, 100_333);
    assert.equal(await recordedBalance(item), 0);
  });

  void it("fits a payment before both the negotiation and a later receipt", async () => {
    const item = await paymentFixture(PREFIX);
    await negotiate(item);
    await pay(item, { date: "2026-02-15", amountCents: 20_000 });
    // 333 of interest, 70,333 of principal; 235 more until 10/02, all of it forgiven by the 500.
    // Suspended on 15/02, so the 20,000 are principal: 50,333.
    await pay(item, { date: "2026-02-05", amountCents: 30_000 });
    assert.equal(await recordedBalance(item), 50_333);
  });

  void it("refuses money that would be left over after a later reduction of the principal", async () => {
    const item = await paymentFixture(PREFIX);
    await db.installmentAdjustment.create({
      data: {
        installmentId: item.installmentId,
        type: "CORRECTION",
        amountCents: -10_000,
        effectiveDate: new Date("2026-02-10T00:00:00Z"),
        reason: "Valor revisto",
      },
    });
    const refused = await preview(item, { date: "2026-02-05", amountCents: 100_333 });
    assert.match(refused.error ?? "", /no máximo R\$\s903,33.*diminuiu até 10\/02\/2026/u);
    const suggested = await preview(item, { date: "2026-02-05" });
    assert.equal(suggested.line?.quote.receivedCents, 90_333);
    const partial = await preview(item, { date: "2026-02-05", amountCents: 20_000 });
    assert.equal(partial.line?.later?.balanceCents, 70_333);
  });
});

void describe("payments entered out of order", () => {
  void it("reaches the same cents as the same payments entered in order", async () => {
    const ordered = await paymentFixture(PREFIX);
    await pay(ordered, { date: "2026-02-10", amountCents: 30_000 });
    await pay(ordered, { date: "2026-02-20", amountCents: 20_000 });
    const swapped = await paymentFixture(PREFIX);
    await pay(swapped, { date: "2026-02-20", amountCents: 20_000 });
    assert.equal(await recordedBalance(swapped), 81_333);
    await pay(swapped, { date: "2026-02-10", amountCents: 30_000 });
    // 666.67 until 10/02, then ten days on 70,667 (471.11): 1,138 of interest instead of 1,333.
    for (const item of [ordered, swapped]) {
      assert.equal(await recordedBalance(item), 51_138);
      // Ten more days on 51,138 (340.92): 1,479 in all.
      assert.equal(await settlementOn(item, "2026-03-02"), 51_479);
    }
  });

  void it("suggests what still fits and refuses more, naming the later payment", async () => {
    const item = await paymentFixture(PREFIX);
    await pay(item, { date: "2026-02-20", amountCents: 20_000 });
    // 80,799 + 20,000 = 100,000 + 799 of interest once the principal falls on 10/02.
    const suggested = await preview(item, { date: "2026-02-10" });
    assert.equal(suggested.line?.quote.receivedCents, 80_799);
    const refused = await preview(item, { date: "2026-02-10", amountCents: 80_800 });
    assert.match(refused.error ?? "", /R\$\s200,00 em 20\/02\/2026.*máximo R\$\s807,99/u);
    await pay(item, { date: "2026-02-10" });
    assert.equal(await recordedBalance(item), 0);
  });

  void it("explains the next step when the later payment already settled the installment", async () => {
    const item = await paymentFixture(PREFIX);
    await pay(item, { date: "2026-02-20" });
    const refused = await preview(item, { date: "2026-02-10" });
    assert.equal(refused.line, null);
    assert.match(refused.error ?? "", /R\$\s1\.013,33 em 20\/02\/2026.*Estorne/u);
    await assert.rejects(pay(item, { date: "2026-02-10", amountCents: 1000 }), /Estorne/u);
  });

  void it("grants the punctuality discount that both on-time payments complete", async () => {
    const item = await paymentFixture(PREFIX);
    await pay(item, { date: "2026-01-25", amountCents: 20_000 });
    const entry = await pay(item, { date: "2026-01-20" });
    assert.equal(entry.amountCents, 60_000);
    assert.equal(await recordedBalance(item), 0);
    const [discount] = await db.installmentAdjustment.findMany({
      where: { installmentId: item.installmentId },
    });
    assert.equal(discount?.amountCents, -20_000);
    assert.equal(discount.effectiveDate?.toISOString().slice(0, 10), "2026-01-25");
  });

  void it("fits a receipt whose interest had been waived", async () => {
    const item = await paymentFixture(PREFIX);
    await pay(item, { date: "2026-02-20", amountCents: 20_000, charges: { interestCents: 0 } });
    assert.equal(await recordedBalance(item), 80_000);
    // 667 paid on 10/02; only the 471 accrued since then are waived.
    await pay(item, { date: "2026-02-10", amountCents: 30_000 });
    assert.equal(await recordedBalance(item), 50_667);
  });

  void it("goes back to the first payment alone when the earlier one is cancelled", async () => {
    const item = await paymentFixture(PREFIX);
    await pay(item, { date: "2026-02-20", amountCents: 20_000 });
    await cancel(await pay(item, { date: "2026-02-10", amountCents: 30_000 }));
    assert.equal(await recordedBalance(item), 81_333);
  });
});

void describe("undoing a negotiation", () => {
  void it("restores the due date and the charges, keeps the history and accepts the old date", async () => {
    const item = await paymentFixture(PREFIX);
    const agreementId = await negotiate(item);
    assert.equal(await settlementOn(item, "2026-02-15"), 100_167);
    assert.deepEqual(await undo(agreementId), { installmentId: item.installmentId, undone: true });

    const installment = await db.installment.findUniqueOrThrow({
      where: { id: item.installmentId },
    });
    assert.equal(installment.dueDate.toISOString().slice(0, 10), "2026-01-31");
    assert.equal(installment.suspendedUntil, null);
    assert.equal(await recordedBalance(item), 100_000);
    // Fifteen days late again: 1,000 of interest and no forgiveness.
    assert.equal(await settlementOn(item, "2026-02-15"), 101_000);

    const contract = await db.contract.findUniqueOrThrow({ where: { id: item.contractId } });
    const [history] = await finance(db, ADMIN.id).treatmentHistory(contract.studentId);
    assert.equal(history?.id, agreementId);
    assert.equal(history.undoReason, REASON);
    assert.equal(history.undoneByName, ADMIN.name);
    // Soft-deleted, never erased.
    assert.equal(
      await db.installmentAdjustment.count({
        where: { installmentId: item.installmentId, deletedAt: { not: null } },
      }),
      2,
    );

    const entry = await pay(item, { date: "2026-02-05" });
    assert.equal(entry.amountCents, 100_333);
    assert.equal(await recordedBalance(item), 0);
  });

  void it("answers a repeated request without undoing twice, also at the same time", async () => {
    const item = await paymentFixture(PREFIX);
    const agreementId = await negotiate(item);
    const answers = await Promise.all([undo(agreementId), undo(agreementId)]);
    assert.deepEqual(answers.map((answer) => answer.undone).toSorted(), [false, true]);
    assert.equal(await recordedBalance(item), 100_000);
  });

  void it("asks to cancel a later payment first, then follows the safe order to the end", async () => {
    const item = await paymentFixture(PREFIX);
    const agreementId = await negotiate(item);
    const later = await pay(item, { date: "2026-02-15", amountCents: 20_167 });
    const options = await finance(db, ADMIN.id).treatmentUndoOptions(item.installmentId);
    assert.match(options?.blocker ?? "", /R\$\s201,67 em 15\/02\/2026.*Estorne/u);
    await assert.rejects(undo(agreementId), /R\$\s201,67 em 15\/02\/2026.*Estorne/u);
    assert.equal(await recordedBalance(item), 80_000);

    await cancel(later);
    await undo(agreementId);
    const entry = await pay(item, { date: "2026-02-05" });
    assert.equal(entry.amountCents, 100_333);
    assert.equal(await recordedBalance(item), 0);
  });

  void it("recalculates a payment that was dated before the negotiation", async () => {
    const item = await paymentFixture(PREFIX);
    const agreementId = await negotiate(item);
    await pay(item, { date: "2026-02-05", amountCents: 20_000 });
    await undo(agreementId);
    assert.equal(await recordedBalance(item), 80_333);
    // 333.33 until 05/02 plus twenty days on 80,333 (1,071.11): 1,404 in all, 333 already paid.
    assert.equal(await settlementOn(item, "2026-02-25"), 81_404);
  });

  void it("undoes successive negotiations from the newest to the oldest", async () => {
    const item = await paymentFixture(PREFIX);
    const first = await negotiate(item);
    const second = await negotiate(item, {
      now: new Date("2026-02-25T12:00:00Z"),
      newDueDate: "2026-03-10",
      reductionCents: 100,
    });
    await assert.rejects(undo(first), /mais recente, de 25\/02\/2026/u);
    await undo(second);
    const restored = await db.installment.findUniqueOrThrow({ where: { id: item.installmentId } });
    assert.equal(restored.dueDate.toISOString().slice(0, 10), "2026-02-20");
    assert.equal(restored.suspendedUntil?.toISOString().slice(0, 10), "2026-02-20");
    assert.equal(await recordedBalance(item), 100_167);
    await undo(first);
    assert.equal(await recordedBalance(item), 100_000);
  });
});

void describe("undoing what a contract restructure agreed", () => {
  void it("is refused here and points to the contract's history", async () => {
    const item = await paymentFixture(PREFIX);
    const id = await negotiate(item);
    const { commandId } = await db.installmentAgreement.findUniqueOrThrow({ where: { id } });
    await db.contractRestructure.create({
      data: {
        commandId,
        contractId: item.contractId,
        fingerprint: "test",
        actorId: ADMIN.id,
        actorName: ADMIN.name,
        effectiveDate: AGREED_AT,
        reason: "Remanejamento",
        snapshot: {},
      },
    });
    const options = await finance(db, ADMIN.id).treatmentUndoOptions(item.installmentId);
    assert.match(options?.blocker ?? "", /pelo histórico do contrato/u);
    await assert.rejects(undo(id), /pelo histórico do contrato/u);
    assert.equal(await recordedBalance(item), 100_167);
    const agreement = await db.installmentAgreement.findUniqueOrThrow({ where: { id } });
    assert.equal(agreement.deletedAt, null);
  });
});

void describe("cancelling a receipt takes back what it was granted or charged", () => {
  void it("drops the punctuality discount, which the right receipt earns again", async () => {
    const item = await paymentFixture(PREFIX);
    const wrong = await pay(item, { date: "2026-01-30" });
    assert.equal(wrong.amountCents, 80_000);
    await cancel(wrong);
    assert.equal(await recordedBalance(item), 100_000);
    assert.equal(await settlementOn(item, "2026-02-15"), 101_000);
    const right = await pay(item, { date: "2026-01-30" });
    assert.equal(right.amountCents, 80_000);
    assert.equal(await recordedBalance(item), 0);
  });

  void it("drops it as well when only part of the receipt is cancelled", async () => {
    const item = await paymentFixture(PREFIX);
    await cancel(await pay(item, { date: "2026-01-30" }), 30_000);
    assert.equal(await recordedBalance(item), 50_000);
    // The missing 300 paid on time complete the discount again.
    assert.equal(await settlementOn(item, "2026-01-30"), 30_000);
  });

  void it("drops it when another receipt that completed it is cancelled", async () => {
    const item = await paymentFixture(PREFIX);
    const first = await pay(item, { date: "2026-01-20", amountCents: 20_000 });
    await pay(item, { date: "2026-01-25" });
    assert.equal(await recordedBalance(item), 0);
    await cancel(first);
    assert.equal(await recordedBalance(item), 40_000);
  });

  void it("allows granting the late discount again", async () => {
    const item = await paymentFixture(PREFIX);
    const charges = { grantPunctualityDiscount: true };
    const wrong = await pay(item, { date: "2026-02-15", charges });
    assert.equal(wrong.amountCents, 81_000);
    await cancel(wrong);
    assert.equal(await recordedBalance(item), 101_000);
    const right = await pay(item, { date: "2026-02-15", charges });
    assert.equal(right.amountCents, 81_000);
    assert.equal(await recordedBalance(item), 0);
  });

  void it("drops typed fees and waivers, and only those of that receipt", async () => {
    for (const charges of [
      { lateFeeCents: 500 },
      { interestCents: 300 },
      { interestCents: 0 },
      { lateFeeCents: 500, forgiveCharges: true },
    ]) {
      const item = await paymentFixture(PREFIX);
      await cancel(await pay(item, { date: "2026-02-15", charges }));
      // Only the 1,000 of interest accrued by 15/02 remain.
      assert.equal(await recordedBalance(item), 101_000);
    }
    const item = await paymentFixture(PREFIX);
    await pay(item, { date: "2026-02-15", amountCents: 10_000, charges: { lateFeeCents: 500 } });
    await cancel(
      await pay(item, { date: "2026-02-15", amountCents: 10_000, charges: { lateFeeCents: 700 } }),
    );
    assert.equal(await recordedBalance(item), 91_500);
  });

  void it("asks for the newest receipt first when the rest would exceed the installment", async () => {
    const item = await paymentFixture(PREFIX);
    const first = await pay(item, {
      date: "2026-02-15",
      amountCents: 300,
      charges: { lateFeeCents: 500 },
    });
    const second = await pay(item, { date: "2026-02-15" });
    assert.equal(second.amountCents, 101_200);
    await assert.rejects(cancel(first), /Estorne primeiro o recebimento mais recente/u);
    assert.equal(await recordedBalance(item), 0);
    await cancel(second);
    await cancel(first);
    assert.equal(await recordedBalance(item), 101_000);
  });
});

void describe("charges chosen on the payment itself", () => {
  void it("takes an explicit zero as no interest on this payment only", async () => {
    for (const charges of [
      { interestCents: 0 },
      { interestPct: 0 },
      { interestCents: 0, lateFeeCents: 0 },
    ]) {
      const item = await paymentFixture(PREFIX);
      const entry = await pay(item, { date: "2026-02-15", charges });
      assert.equal(entry.amountCents, 100_000);
      assert.equal(await recordedBalance(item), 0);
    }
    const partial = await paymentFixture(PREFIX);
    await pay(partial, { date: "2026-02-15", amountCents: 40_000, charges: { interestCents: 0 } });
    assert.equal(await recordedBalance(partial), 60_000);
    // Fifteen more days on 60,000 at 2%/30: 600.
    assert.equal(await settlementOn(partial, "2026-03-02"), 60_600);
  });

  void it("keeps contractual interest when only the late fee is zero", async () => {
    const item = await paymentFixture(PREFIX);
    const entry = await pay(item, { date: "2026-02-15", charges: { lateFeeCents: 0 } });
    assert.equal(entry.amountCents, 101_000);
  });

  void it("waives the charges without granting the punctuality discount", async () => {
    const item = await paymentFixture(PREFIX);
    const entry = await pay(item, {
      date: "2026-02-15",
      charges: { lateFeeCents: 500, forgiveCharges: true },
    });
    assert.equal(entry.amountCents, 100_000);
    assert.equal(await recordedBalance(item), 0);
    const rows = await db.installmentAdjustment.findMany({
      where: { installmentId: item.installmentId },
      select: { type: true, amountCents: true, reason: true },
      orderBy: { amountCents: "asc" },
    });
    assert.deepEqual(rows, [
      { type: "CORRECTION", amountCents: -1500, reason: "Encargos perdoados no recebimento" },
      { type: "LATE_FEE", amountCents: 500, reason: "Multa informada no recebimento" },
      { type: "INTEREST", amountCents: 1000, reason: "Juros contratuais" },
    ]);
  });
});

/** Only contracts brought from the previous system may lack terms; they carry no command. */
const IMPORTED = { commandId: null, commandFingerprint: null };
void describe("contract without terms", () => {
  void it("charges and discounts nothing, and stays null", async () => {
    for (const [date, terms] of [
      ["2026-02-15", { interestRatePctMonthly: null }],
      ["2026-01-20", { punctualityDiscountPct: null }],
      ["2026-02-15", { interestRatePctMonthly: null, punctualityDiscountPct: null }],
    ] as const) {
      const item = await paymentFixture(PREFIX);
      await db.contract.update({ where: { id: item.contractId }, data: { ...IMPORTED, ...terms } });
      const entry = await pay(item, { date });
      assert.equal(entry.amountCents, 100_000);
      assert.equal(await recordedBalance(item), 0);
      const contract = await db.contract.findUniqueOrThrow({ where: { id: item.contractId } });
      for (const key of Object.keys(terms))
        assert.equal(contract[key as keyof typeof contract], null);
    }
  });

  void it("still applies the term that exists", async () => {
    const item = await paymentFixture(PREFIX);
    await db.contract.update({
      where: { id: item.contractId },
      data: { ...IMPORTED, interestRatePctMonthly: null },
    });
    // The 20% discount stands although no interest was agreed.
    assert.equal(await settlementOn(item, "2026-01-20"), 80_000);
  });
});
