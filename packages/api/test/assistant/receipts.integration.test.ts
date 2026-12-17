import assert from "node:assert/strict";
import { it } from "node:test";
import { db } from "@lazuli/db";
import { caller } from "../support/finance-test-support.js";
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
