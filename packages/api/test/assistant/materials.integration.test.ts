import assert from "node:assert/strict";
import { it } from "node:test";
import { db } from "@lazuli/db";
import { caller } from "../support/finance-test-support.js";
import { paymentFixture, cleanPaymentOperations } from "../support/payment-operation.js";
import { subject } from "./subject.js";

void it("matches student acquisitions and uses catalog codes instead of order text", async (test) => {
  const prefix = "Assistant materials ";
  test.after(() => cleanPaymentOperations(prefix));
  const { contractId } = await paymentFixture(prefix);
  const { studentId } = await db.contract.findUniqueOrThrow({ where: { id: contractId } });
  const order = { contractId };
  await db.materialOrder.updateMany({
    where: { order },
    data: { name: "private", stageCode: "private" },
  });
  await db.materialOrderItem.updateMany({
    where: { materialOrder: { order } },
    data: { name: "private", stageCode: "private" },
  });
  const list = subject({ nome: "lista_materiais", paths: ["finance.studentMaterials"] });
  await list.check("observacoes", true);
  const page = await caller().finance.studentMaterials({ studentId });
  const result = await list.read({ aluno: list.token(studentId) });
  assert.equal(result.total, page.acquisitions.length);
  assert.equal(result.rows[0]?.livros, page.acquiredCount);
  assert.equal(result.rows[0]?.titulos, "T1");
  assert.ok(!JSON.stringify(result).includes("private"));
});
