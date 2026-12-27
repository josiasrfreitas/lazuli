import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { db } from "@lazuli/db";
import { finance } from "../../src/finance/index.js";
import { ADMIN, caller, ensureAdminUser } from "../support/finance-test-support.js";
import {
  cleanPaymentOperations,
  confirmPaymentCommand,
  paymentCommand,
  paymentFixture,
} from "../support/payment-operation.js";

const PREFIX = "Payment reversal integration ";
const NOW = new Date("2026-09-30T12:00:00.000Z");

void before(ensureAdminUser);
void after(async () => {
  const paymentEntry = { payer: { name: { startsWith: PREFIX } } };
  await db.paymentReversalProof.deleteMany({ where: { reversal: { paymentEntry } } });
  await db.paymentReversalAllocation.deleteMany({ where: { reversal: { paymentEntry } } });
  await db.paymentReversal.deleteMany({ where: { paymentEntry } });
  await cleanPaymentOperations(PREFIX);
});

void it("quotes the fixture's own price whatever the school had saved before", async () => {
  await paymentFixture(PREFIX);
  await db.financeSettings.update({
    where: { id: "singleton" },
    data: { adultMaterialCashPriceCents: 9_900, materialCardFeeRates: { "1": 3.5 } },
  });
  const fixture = await paymentFixture(PREFIX);
  const { amountCents } = await db.installment.findUniqueOrThrow({
    where: { id: fixture.installmentId },
  });
  // Four months of R$ 250,00 in one installment.
  assert.equal(amountCents, 100_000);
});

void it("reopens installment balance with partial cancellation and refund while preserving the receipt", async () => {
  const fixture = await paymentFixture(PREFIX);
  const [payment] = await confirmPaymentCommand(
    await paymentCommand({ ...fixture, date: "2026-01-31", amountCents: 12_000 }),
  );
  assert.ok(payment);
  const allocation = await db.paymentAllocation.findFirstOrThrow({
    where: { paymentEntryId: payment.id },
  });
  const firstCommand = {
    commandId: randomUUID(),
    paymentEntryId: payment.id,
    kind: "CANCELLATION" as const,
    seenAvailableCents: payment.amountCents,
    allocations: [{ paymentAllocationId: allocation.id, amountCents: 4_000 }],
  };
  const cancelled = await caller().finance.reversePayment(firstCommand);
  const replay = await caller().finance.reversePayment(firstCommand);
  assert.equal(replay.id, cancelled.id);
  const [beforeRefund] = await finance(db, ADMIN.id).previewPayments(
    { date: "2026-02-15", items: [{ installmentId: fixture.installmentId }] },
    NOW,
  );
  assert.ok(beforeRefund?.line);
  const refunded = await caller().finance.reversePayment({
    commandId: randomUUID(),
    paymentEntryId: payment.id,
    kind: "REFUND",
    occurredOn: new Date("2026-02-15T00:00:00.000Z"),
    refundMethod: "PIX",
    seenAvailableCents: payment.amountCents - 4_000,
    allocations: [{ paymentAllocationId: allocation.id, amountCents: 3_000 }],
  });
  assert.equal(refunded.amountCents, 3_000);
  const options = await caller().finance.paymentReversalOptions({ paymentEntryId: payment.id });
  assert.equal(options.allocations[0]?.availableAmountCents, allocation.amountCents - 7_000);
  assert.equal(options.reversals.length, 2);
  assert.equal(options.reversals.find((row) => row.id === refunded.id)?.occurredOn, "2026-02-15");
  const [atRefund] = await finance(db, ADMIN.id).previewPayments(
    { date: "2026-02-15", items: [{ installmentId: fixture.installmentId }] },
    NOW,
  );
  assert.ok(atRefund?.line);
  assert.equal(atRefund.line.quote.newInterestCents, beforeRefund.line.quote.newInterestCents);
  const [beforeRefundDate] = await finance(db, ADMIN.id).previewPayments(
    { date: "2026-02-14", items: [{ installmentId: fixture.installmentId }] },
    NOW,
  );
  assert.equal(beforeRefundDate?.error, null);
  const storedPayment = await db.paymentEntry.findUniqueOrThrow({ where: { id: payment.id } });
  const storedAllocation = await db.paymentAllocation.findUniqueOrThrow({
    where: { id: allocation.id },
  });
  assert.equal(storedPayment.amountCents, payment.amountCents);
  assert.equal(storedAllocation.amountCents, allocation.amountCents);

  const contract = await db.contract.findUniqueOrThrow({ where: { id: fixture.contractId } });
  const list = await finance(db, ADMIN.id).installments(
    { studentId: contract.studentId, view: "all", page: 1, pageSize: 25 },
    NOW,
  );
  assert.ok("rows" in list);
  const row = list.rows.find((item) => item.installmentId === fixture.installmentId);
  assert.equal(row?.paidAmountCents, allocation.amountCents - 7_000);

  await assert.rejects(
    caller().finance.reversePayment({
      commandId: randomUUID(),
      paymentEntryId: payment.id,
      kind: "REFUND",
      occurredOn: new Date("2026-02-16T00:00:00.000Z"),
      refundMethod: "PIX",
      seenAvailableCents: payment.amountCents - 7_000,
      allocations: [{ paymentAllocationId: allocation.id, amountCents: allocation.amountCents }],
    }),
    /saldo disponível/u,
  );
});

async function renameStudent(contractId: string, fullName: string): Promise<string> {
  const { studentId } = await db.contract.findUniqueOrThrow({ where: { id: contractId } });
  await db.student.update({ where: { id: studentId }, data: { fullName } });
  return studentId;
}

void it("names the student of every installment a shared payment covers", async () => {
  const ana = await paymentFixture(PREFIX);
  const bruno = await paymentFixture(PREFIX, ana.payerId);
  const anaId = await renameStudent(ana.contractId, `${PREFIX}Ana`);
  const brunoId = await renameStudent(bruno.contractId, `${PREFIX}Bruno`);
  const left = await paymentCommand({ ...ana, date: "2026-01-31" });
  const right = await paymentCommand({ ...bruno, date: "2026-01-31" });
  const [one] = left.receipts;
  const [other] = right.receipts;
  assert.ok(one && other);
  const [payment] = await confirmPaymentCommand({
    ...left,
    receipts: [
      {
        ...one,
        amountCents: one.amountCents + other.amountCents,
        allocations: [...one.allocations, ...other.allocations],
      },
    ],
  });
  assert.ok(payment);
  const options = await caller().finance.paymentReversalOptions({ paymentEntryId: payment.id });
  const students = new Map(options.allocations.map((row) => [row.installmentId, row.students]));
  assert.deepEqual(students.get(ana.installmentId), [
    { studentId: anaId, fullName: `${PREFIX}Ana` },
  ]);
  assert.deepEqual(students.get(bruno.installmentId), [
    { studentId: brunoId, fullName: `${PREFIX}Bruno` },
  ]);
});
