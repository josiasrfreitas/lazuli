import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { db } from "@lazuli/db";
import { finance } from "../../src/finance/index.js";
import { ADMIN } from "../support/finance-test-support.js";
import {
  PAYMENT_NOW,
  paymentFixture,
  paymentCommand,
  confirmPaymentCommand,
  cleanPaymentOperations,
} from "../support/payment-operation.js";

const PREFIX = "Punctuality override integration ";
const LATE = "2026-03-02";
const NOMINAL = 100_000;
// The fixture contract grants 20% for punctuality.
const DISCOUNT = 20_000;
void after(() => cleanPaymentOperations(PREFIX));

async function collectible(installmentId: string): Promise<{ balance: number; paid: number }> {
  const rows = await finance(db, ADMIN.id).installments(
    { view: "all", page: 1, pageSize: 25, search: PREFIX },
    PAYMENT_NOW,
  );
  if (!("rows" in rows)) throw new Error("Wrong query view");
  const row = rows.rows.find((entry) => entry.installmentId === installmentId);
  return { balance: row?.collectibleBalanceCents ?? -1, paid: row?.paidAmountCents ?? -1 };
}

async function adjustments(
  installmentId: string,
): Promise<{ type: string; amountCents: number; chargeOnly: boolean; reason: string | null }[]> {
  const rows = await db.installmentAdjustment.findMany({
    where: { installmentId },
    orderBy: [{ type: "asc" }, { amountCents: "asc" }],
  });
  return rows.map(({ type, amountCents, chargeOnly, reason }) => ({
    type,
    amountCents,
    chargeOnly,
    reason,
  }));
}

async function contractualInterest(item: {
  installmentId: string;
  payerId: string;
}): Promise<number> {
  const plain = await paymentCommand({ ...item, date: LATE });
  const interest = (plain.receipts[0]?.amountCents ?? 0) - NOMINAL;
  assert.ok(interest > 0, "the fixture accrues contractual interest after 30 days");
  return interest;
}

void describe("punctuality discount granted outside its normal rule", () => {
  void it("grants the discount on an overdue installment and keeps its charges", async () => {
    const item = await paymentFixture(PREFIX);
    const interest = await contractualInterest(item);
    const command = await paymentCommand({
      ...item,
      date: LATE,
      charges: { lateFeeCents: 500, grantPunctualityDiscount: true },
    });
    assert.equal(command.receipts[0]?.amountCents, NOMINAL - DISCOUNT + interest + 500);
    await confirmPaymentCommand(command);

    assert.deepEqual(await adjustments(item.installmentId), [
      { type: "INTEREST", amountCents: interest, chargeOnly: false, reason: "Juros contratuais" },
      {
        type: "LATE_FEE",
        amountCents: 500,
        chargeOnly: true,
        reason: "Multa informada no recebimento",
      },
      {
        type: "DISCOUNT",
        amountCents: -DISCOUNT,
        chargeOnly: false,
        reason: "Desconto de pontualidade concedido fora do prazo",
      },
    ]);
    assert.deepEqual(await collectible(item.installmentId), {
      balance: 0,
      paid: NOMINAL - DISCOUNT + interest + 500,
    });
  });

  void it("grants the discount and forgives contractual and typed charges", async () => {
    const item = await paymentFixture(PREFIX);
    const interest = await contractualInterest(item);
    const command = await paymentCommand({
      ...item,
      date: LATE,
      charges: { lateFeeCents: 500, grantPunctualityDiscount: true, forgiveCharges: true },
    });
    assert.equal(command.receipts[0]?.amountCents, NOMINAL - DISCOUNT);
    await confirmPaymentCommand(command);

    assert.deepEqual(await adjustments(item.installmentId), [
      { type: "INTEREST", amountCents: interest, chargeOnly: false, reason: "Juros contratuais" },
      {
        type: "LATE_FEE",
        amountCents: 500,
        chargeOnly: true,
        reason: "Multa informada no recebimento",
      },
      {
        type: "DISCOUNT",
        amountCents: -DISCOUNT,
        chargeOnly: false,
        reason: "Desconto de pontualidade concedido fora do prazo",
      },
      {
        type: "CORRECTION",
        amountCents: -(interest + 500),
        chargeOnly: true,
        reason: "Encargos perdoados com o desconto de pontualidade",
      },
    ]);
    assert.deepEqual(await collectible(item.installmentId), {
      balance: 0,
      paid: NOMINAL - DISCOUNT,
    });
    // The same discount is never granted twice.
    await assert.rejects(
      paymentCommand({ ...item, date: LATE, charges: { grantPunctualityDiscount: true } }),
      /desconto de pontualidade já concedido/,
    );
  });

  void it("leaves the standard rule unchanged without the opt-in", async () => {
    const late = await paymentFixture(PREFIX);
    const interest = await contractualInterest(late);
    const command = await paymentCommand({ ...late, date: LATE });
    assert.equal(command.receipts[0]?.amountCents, NOMINAL + interest);
    await confirmPaymentCommand(command);
    const lateRows = await adjustments(late.installmentId);
    assert.equal(lateRows.filter((row) => row.type === "DISCOUNT").length, 0);

    const onTime = await paymentFixture(PREFIX);
    const early = await paymentCommand({ ...onTime, date: "2026-01-20" });
    assert.equal(early.receipts[0]?.amountCents, NOMINAL - DISCOUNT);
    await confirmPaymentCommand(early);
    assert.deepEqual(await adjustments(onTime.installmentId), [
      {
        type: "DISCOUNT",
        amountCents: -DISCOUNT,
        chargeOnly: false,
        reason: "Pontualidade contratual",
      },
    ]);
  });
});
