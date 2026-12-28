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

const PREFIX = "Manual charges integration ";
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

async function adjustments(installmentId: string): Promise<
  {
    type: string;
    amountCents: number;
    chargeOnly: boolean;
    ratePct: string | null;
    rateMonthlyPct: string | null;
    rateBasisCents: number | null;
    overdueDays: number | null;
  }[]
> {
  const rows = await db.installmentAdjustment.findMany({
    where: { installmentId },
    orderBy: [{ type: "asc" }, { amountCents: "asc" }],
  });
  return rows.map((row) => ({
    type: row.type,
    amountCents: row.amountCents,
    chargeOnly: row.chargeOnly,
    ratePct: row.ratePct?.toFixed(4) ?? null,
    rateMonthlyPct: row.rateMonthlyPct?.toFixed(4) ?? null,
    rateBasisCents: row.rateBasisCents,
    overdueDays: row.overdueDays,
  }));
}

void describe("fine and interest typed when registering a payment", () => {
  void it("records both as structured charges and typed interest replaces the contractual one", async () => {
    const item = await paymentFixture(PREFIX);
    const plain = await paymentCommand({ ...item, date: "2026-03-02" });
    const contractual = (plain.receipts[0]?.amountCents ?? 0) - 100_000;
    assert.ok(contractual > 0, "the fixture accrues contractual interest after 30 days");

    const command = await paymentCommand({
      ...item,
      date: "2026-03-02",
      charges: { lateFeeCents: 500, interestCents: 1000, interestPct: 1 },
    });
    // Principal, the fine and the typed interest; the contractual interest is not added again.
    assert.equal(command.receipts[0]?.amountCents, 101_500);
    await confirmPaymentCommand(command);

    assert.deepEqual(await adjustments(item.installmentId), [
      {
        type: "INTEREST",
        amountCents: 1000,
        chargeOnly: true,
        ratePct: "1.0000",
        rateMonthlyPct: "1.0000",
        rateBasisCents: 100_000,
        overdueDays: 30,
      },
      {
        type: "INTEREST",
        amountCents: contractual,
        chargeOnly: false,
        ratePct: null,
        rateMonthlyPct: null,
        rateBasisCents: null,
        overdueDays: null,
      },
      {
        type: "LATE_FEE",
        amountCents: 500,
        chargeOnly: true,
        ratePct: null,
        rateMonthlyPct: null,
        rateBasisCents: 100_000,
        overdueDays: 30,
      },
      {
        type: "CORRECTION",
        amountCents: -contractual,
        chargeOnly: true,
        ratePct: null,
        rateMonthlyPct: null,
        rateBasisCents: null,
        overdueDays: null,
      },
    ]);
    assert.deepEqual(await collectible(item.installmentId), { balance: 0, paid: 101_500 });
  });

  void it("adds a fine on top of contractual interest when no interest is typed", async () => {
    const item = await paymentFixture(PREFIX);
    const plain = await paymentCommand({ ...item, date: "2026-03-02" });
    const settlement = plain.receipts[0]?.amountCents ?? 0;
    const command = await paymentCommand({
      ...item,
      date: "2026-03-02",
      charges: { lateFeeCents: 500 },
    });
    assert.equal(command.receipts[0]?.amountCents, settlement + 500);
    await confirmPaymentCommand(command);
    assert.deepEqual(await collectible(item.installmentId), {
      balance: 0,
      paid: settlement + 500,
    });
  });

  void it("turns a typed percentage into cents over the open balance", async () => {
    const item = await paymentFixture(PREFIX);
    const command = await paymentCommand({
      ...item,
      date: "2026-03-02",
      charges: { interestPct: 1.25 },
    });
    assert.equal(command.receipts[0]?.amountCents, 101_250);
    await confirmPaymentCommand(command);
    const rows = await adjustments(item.installmentId);
    const typed = rows.find((row) => row.type === "INTEREST" && row.chargeOnly);
    assert.equal(typed?.amountCents, 1250);
    assert.equal(typed?.ratePct, "1.2500");
  });
});
