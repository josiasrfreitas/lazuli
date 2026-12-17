import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import { db } from "@lazuli/db";
import { ADMIN, caller } from "../support/finance-test-support.js";
import {
  paymentFixture,
  paymentCommand,
  confirmPaymentCommand,
  cleanPaymentOperations,
} from "../support/payment-operation.js";
import { subject } from "./subject.js";

void it("counts only active proofs without multiplying installment payments", async (test) => {
  const prefix = "Assistant payments ";
  test.after(async () => {
    await db.paymentProof.deleteMany({
      where: { paymentEntry: { payer: { name: { startsWith: prefix } } } },
    });
    await cleanPaymentOperations(prefix);
  });
  const item = await paymentFixture(prefix);
  const [entry] = await confirmPaymentCommand(
    await paymentCommand({ ...item, date: "2026-01-31" }),
  );
  assert.ok(entry);
  await db.paymentProof.createMany({
    data: [null, null, new Date()].map((deletedAt) => ({
      deletedAt,
      paymentEntryId: entry.id,
      uploadedById: ADMIN.id,
      key: randomUUID(),
      bucket: "test",
      fileName: "private.pdf",
      contentType: "application/pdf",
      byteLength: 1,
      sha256: "test",
    })),
  });
  const list = subject({ nome: "lista_pagamentos", paths: ["finance.installmentPayments"] });
  await list.check("arquivo", true);
  const page = await caller().finance.installmentPayments({ installmentId: item.installmentId });
  const result = await list.read({
    pagador: list.token(item.payerId, "PAGADOR"),
    de: "2026-01-31",
    ate: "2026-01-31",
  });
  assert.equal(result.total, page.rows.length);
  const [row] = page.rows;
  assert.ok(row);
  assert.equal(result.rows[0]?.valor_reais, row.amountCents / 100);
  assert.equal(result.rows[0]?.comprovantes, row.proofs.length);
  assert.equal(result.rows[0]?.comprovantes, 2);
  assert.ok(!JSON.stringify(result).includes("private.pdf"));
});
