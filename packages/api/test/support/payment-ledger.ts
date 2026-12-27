import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db } from "@lazuli/db";
import type { ManualCharges } from "@lazuli/validators";
import { finance } from "../../src/finance/index.js";
import { ADMIN } from "./finance-test-support.js";
import {
  PAYMENT_NOW,
  cleanPaymentOperations,
  confirmPaymentCommand,
  paymentCommand,
  type paymentFixture,
} from "./payment-operation.js";

export const AGREED_AT = new Date("2026-02-10T12:00:00Z");
export const UNDO_REASON = "A família já havia pago antes do acordo";
export type Item = Awaited<ReturnType<typeof paymentFixture>>;

/** Removes everything these helpers record for the payers of one test file. */
export async function cleanPaymentLedger(prefix: string): Promise<void> {
  const contract = { payer: { name: { startsWith: prefix } } };
  await db.installmentAgreement.deleteMany({ where: { installment: { order: { contract } } } });
  await db.paymentReversalAllocation.deleteMany({
    where: { allocation: { paymentEntry: contract } },
  });
  await db.paymentReversal.deleteMany({ where: { paymentEntry: contract } });
  await db.contractRestructure.deleteMany({ where: { contract } });
  await cleanPaymentOperations(prefix);
}

/** R$ 1.000,00 due 31/01/2026, 2% a month, 20% for punctuality; agreed on 10/02. */
export async function negotiate(
  item: Item,
  terms: { now?: Date; newDueDate?: string; reductionCents?: number; reason?: string } = {},
): Promise<string> {
  const {
    now = AGREED_AT,
    newDueDate = "2026-02-20",
    reductionCents = 500,
    reason = "Prazo combinado",
  } = terms;
  const request = {
    rows: [{ installmentId: item.installmentId, reductionCents, forgiveCharges: false }],
    newDueDate,
  };
  const { version } = await finance(db, ADMIN.id).previewTreatment(request, now);
  const commandId = randomUUID();
  await db.$transaction((tx) =>
    finance(tx, ADMIN.id).confirmTreatment(
      { ...request, version, commandId, reason },
      { actorName: ADMIN.name, now },
    ),
  );
  const row = await db.installmentAgreement.findFirstOrThrow({ where: { commandId } });
  return row.id;
}
export const undo = (agreementId: string): Promise<{ installmentId: string; undone: boolean }> =>
  db.$transaction((tx) =>
    finance(tx, ADMIN.id).undoTreatment(
      { agreementId, reason: UNDO_REASON },
      { actorName: ADMIN.name, now: PAYMENT_NOW },
    ),
  );
export async function pay(
  item: Item,
  input: { date: string; amountCents?: number; charges?: ManualCharges },
): Promise<{ id: string; amountCents: number }> {
  const [entry] = await confirmPaymentCommand(await paymentCommand({ ...item, ...input }));
  assert.ok(entry);
  return entry;
}
export async function cancel(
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
export async function recordedBalance(item: Item): Promise<number> {
  const contract = await db.contract.findUniqueOrThrow({ where: { id: item.contractId } });
  const list = await finance(db, ADMIN.id).installments(
    { view: "all", page: 1, pageSize: 25, studentId: contract.studentId },
    PAYMENT_NOW,
  );
  assert.ok("rows" in list);
  const row = list.rows.find((entry) => entry.installmentId === item.installmentId);
  assert.ok(row);
  return row.expectedAmountCents - row.paidAmountCents;
}
type Preview = Awaited<ReturnType<ReturnType<typeof finance>["previewPayments"]>>[number];
export async function preview(
  item: Item,
  { date, amountCents, charges }: { date: string; amountCents?: number; charges?: ManualCharges },
): Promise<Preview> {
  const [row] = await finance(db, ADMIN.id).previewPayments(
    {
      date,
      items: [
        {
          installmentId: item.installmentId,
          ...(amountCents === undefined ? {} : { amountCents }),
          ...(charges ? { charges } : {}),
        },
      ],
    },
    PAYMENT_NOW,
  );
  assert.ok(row);
  return row;
}
export const settlementOn = async (item: Item, date: string): Promise<number | undefined> => {
  const row = await preview(item, { date });
  return row.line?.quote.settlementCents;
};

/** Gives money back to the family, which reopens the installment from that date on. */
export async function refund(
  payment: { id: string; amountCents: number },
  input: { date: string; amountCents: number },
): Promise<void> {
  const allocation = await db.paymentAllocation.findFirstOrThrow({
    where: { paymentEntryId: payment.id },
  });
  await db.$transaction((tx) =>
    finance(tx, ADMIN.id).reversePayment(
      {
        commandId: randomUUID(),
        paymentEntryId: payment.id,
        kind: "REFUND",
        refundMethod: "PIX",
        occurredOn: new Date(`${input.date}T00:00:00.000Z`),
        seenAvailableCents: payment.amountCents,
        allocations: [{ paymentAllocationId: allocation.id, amountCents: input.amountCents }],
      },
      PAYMENT_NOW,
    ),
  );
}
