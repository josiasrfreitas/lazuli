import { randomUUID } from "node:crypto";
import { cardFeeQuote } from "@lazuli/domain";
import assert from "node:assert/strict";
import { it } from "node:test";
import { db } from "@lazuli/db";
import { caller, ensureAdminUser } from "../support/finance-test-support.js";
import {
  paymentFixture,
  paymentCommand,
  confirmPaymentCommand,
  cleanPaymentOperations,
} from "../support/payment-operation.js";
import { subject } from "./subject.js";

void it("matches the student's receipt history before reversals and excludes proof metadata", async (test) => {
  const prefix = "Assistant receipts ";
  test.after(() => cleanPaymentOperations(prefix));
  const item = await paymentFixture(prefix);
  const { studentId } = await db.contract.findUniqueOrThrow({ where: { id: item.contractId } });
  await confirmPaymentCommand(await paymentCommand({ ...item, date: "2026-01-31" }));
  const list = subject({ nome: "lista_recebimentos", paths: ["finance.studentPayments"] });
  await list.check("terceiro", true);
  const { rows } = await caller().finance.studentPayments({ studentId });
  const result = await list.read({ pagador: list.token(item.payerId) });
  assert.equal(result.total, rows.length);
  const [row] = rows;
  assert.ok(row);
  assert.equal(result.rows[0]?.valor_reais, row.amountCents / 100);
  assert.equal(result.rows[0]?.taxa_reais, row.cardFeeCents / 100);
  assert.equal(result.rows[0]?.comprovantes, row.proofs.length);
  assert.equal(result.rows[0]?.comprovantes, 0);
});

void it("keeps the original school amount separate from a partial refund for either bearer", async (test) => {
  await ensureAdminUser();
  const prefix = "Assistant card receipts ";
  test.after(async () => {
    const paymentEntry = { payer: { name: { startsWith: prefix } } };
    await db.paymentReversalAllocation.deleteMany({ where: { reversal: { paymentEntry } } });
    await db.paymentReversal.deleteMany({ where: { paymentEntry } });
    await cleanPaymentOperations(prefix);
  });
  for (const bearer of ["STUDENT", "SCHOOL"] as const) {
    const item = await paymentFixture(prefix);
    const book = await db.order.create({
      data: {
        contractId: item.contractId,
        kind: "MATERIAL",
        principalAmountCents: 18000,
        startDate: new Date("2026-01-31"),
        dueDay: 10,
        installments: {
          create: { sequenceNumber: 1, dueDate: new Date("2026-01-31"), amountCents: 18000 },
        },
      },
      include: { installments: true },
    });
    const command = await paymentCommand({
      ...item,
      installmentId: book.installments[0]!.id,
      date: "2026-01-31",
      amountCents: 9000,
    });
    const quote = cardFeeQuote({ priceCents: 9000, cardFeePct: 10, bearer });
    const [entry] = await confirmPaymentCommand({
      ...command,
      method: "CREDIT",
      receipts: command.receipts.map((receipt) => ({
        ...receipt,
        externalInstallments: 2,
        cardFee: { pct: 10, bearer, feeCents: quote.feeCents },
      })),
    });
    assert.ok(entry);
    const options = await caller().finance.paymentReversalOptions({ paymentEntryId: entry.id });
    await caller().finance.reversePayment({
      commandId: randomUUID(),
      paymentEntryId: entry.id,
      kind: "REFUND",
      refundMethod: "PIX",
      occurredOn: new Date("2026-02-15"),
      seenAvailableCents: options.availableAmountCents,
      allocations: [{ paymentAllocationId: options.allocations[0]!.id, amountCents: 1500 }],
    });
    const { studentId } = await db.contract.findUniqueOrThrow({ where: { id: item.contractId } });
    const {
      rows: [payment],
    } = await caller().finance.studentPayments({ studentId });
    assert.ok(payment);
    const list = subject({ nome: "lista_recebimentos", paths: ["finance.studentPayments"] });
    const {
      rows: [row],
    } = await list.read({ pagador: list.token(item.payerId) });
    assert.equal(row?.responsavel_taxa, payment.cardFeeBearer);
    assert.equal(row?.taxa_reais, payment.cardFeeCents / 100);
    assert.equal(row?.valor_reais, payment.amountCents / 100);
    assert.equal(row?.liquido_reais, bearer === "STUDENT" ? 90 : 81);
    assert.equal(row?.estorno_reais, payment.reversals[0]!.amountCents / 100);
  }
});
