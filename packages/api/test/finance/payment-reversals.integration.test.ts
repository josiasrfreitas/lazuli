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

/** The one charge of the fixture, as the contract's detail, its schedule and its summary tell it. */
async function toldByContract(contractId: string): Promise<{
  line: { paidCents: number; balanceCents: number; status: string };
  schedule: { paidCents: number; balanceCents: number };
  summaryCents: number;
}> {
  const { orders, calendar, financialSummary } = await finance(db, ADMIN.id).readContract(
    contractId,
    NOW,
  );
  const lines = orders.flatMap((order) => order.installments);
  assert.equal(lines.length, 1);
  assert.equal(calendar.length, 1);
  const { paidCents, balanceCents, status } = lines[0]!;
  return {
    line: { paidCents, balanceCents, status },
    schedule: { paidCents: calendar[0]!.paidCents, balanceCents: calendar[0]!.balanceCents },
    summaryCents:
      financialSummary.overdueCents + financialSummary.dueTodayCents + financialSummary.futureCents,
  };
}

void it("takes cancellations and refunds out of the contract's detail and schedule", async () => {
  const fixture = await paymentFixture(PREFIX);
  const [payment] = await confirmPaymentCommand(
    await paymentCommand({ ...fixture, date: "2026-01-31", amountCents: 12_000 }),
  );
  assert.ok(payment);
  const allocation = await db.paymentAllocation.findFirstOrThrow({
    where: { paymentEntryId: payment.id },
  });
  const giveBack = async (
    amountCents: number,
    how: { seenAvailableCents: number } & (
      | { kind: "CANCELLATION" }
      | { kind: "REFUND"; occurredOn: Date; refundMethod: "PIX" }
    ),
  ): Promise<void> => {
    await caller().finance.reversePayment({
      commandId: randomUUID(),
      paymentEntryId: payment.id,
      allocations: [{ paymentAllocationId: allocation.id, amountCents }],
      ...how,
    });
  };

  await giveBack(4_000, { kind: "CANCELLATION", seenAvailableCents: 12_000 });
  assert.deepEqual(await toldByContract(fixture.contractId), {
    line: { paidCents: 8_000, balanceCents: 92_000, status: "OVERDUE" },
    schedule: { paidCents: 8_000, balanceCents: 92_000 },
    summaryCents: 92_000,
  });

  await giveBack(8_000, {
    kind: "REFUND",
    occurredOn: new Date("2026-02-15T00:00:00.000Z"),
    refundMethod: "PIX",
    seenAvailableCents: 8_000,
  });
  assert.deepEqual(await toldByContract(fixture.contractId), {
    line: { paidCents: 0, balanceCents: 100_000, status: "OVERDUE" },
    schedule: { paidCents: 0, balanceCents: 100_000 },
    summaryCents: 100_000,
  });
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

/** The money beyond the total goes as a charge of the payment, as the payment form sends it. */
async function payBeyond(
  charge: Pick<Charge, "id" | "payerId">,
  as: "lateFeeCents" | "interestCents",
): Promise<string> {
  const target = { installmentId: charge.id, payerId: charge.payerId, date: "2026-01-31" };
  const quoted = await paymentCommand(target);
  const owed = quoted.receipts[0]!.amountCents;
  const [payment] = await confirmPaymentCommand(
    await paymentCommand({ ...target, amountCents: PAID, charges: { [as]: PAID - owed } }),
  );
  return payment!.id;
}
type Charge = { id: string; payerId: string; kind: "ENROLLMENT_FEE" | "MATERIAL" | "OTHER" };
const PAID = 999_999;

async function loose(payerId: string, kind: Charge["kind"]): Promise<Charge> {
  const dueDate = new Date("2026-01-31");
  const order = await db.order.create({
    data: {
      payerId,
      kind,
      principalAmountCents: 10_000,
      startDate: dueDate,
      dueDay: 10,
      installments: { create: { sequenceNumber: 1, dueDate, amountCents: 10_000 } },
    },
    include: { installments: true },
  });
  return { id: order.installments[0]!.id, payerId, kind };
}

async function owedOf(installmentId: string): Promise<number | undefined> {
  const [row] = await finance(db, ADMIN.id).previewPayments(
    { date: "2026-01-31", items: [{ installmentId }] },
    NOW,
  );
  return row?.line?.quote.settlementCents;
}

void it("accepts R$ 9.999,99 for a charge of R$ 100,00 and leaves it as before when undone", async () => {
  const { payerId } = await paymentFixture(PREFIX);
  for (const kind of ["ENROLLMENT_FEE", "MATERIAL", "OTHER"] as const)
    for (const as of ["lateFeeCents", "interestCents"] as const) {
      const charge = await loose(payerId, kind);
      const paymentEntryId = await payBeyond(charge, as);
      assert.equal(await owedOf(charge.id), 0, `${kind} settled`);
      const allocation = await db.paymentAllocation.findFirstOrThrow({ where: { paymentEntryId } });
      await caller().finance.reversePayment({
        commandId: randomUUID(),
        paymentEntryId,
        kind: "CANCELLATION",
        reason: "Lançado por engano",
        seenAvailableCents: PAID,
        allocations: [{ paymentAllocationId: allocation.id, amountCents: PAID }],
      });
      assert.equal(await owedOf(charge.id), 10_000, `${kind} as before`);
    }
});
