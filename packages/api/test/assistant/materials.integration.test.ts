import assert from "node:assert/strict";
import { it } from "node:test";
import { db } from "@lazuli/db";
import { caller } from "../support/finance-test-support.js";
import { paymentFixture, cleanPaymentOperations } from "../support/payment-operation.js";
import { subject } from "./subject.js";

void it("matches student acquisitions and uses catalog codes instead of order text", async (test) => {
  const prefix = "Assistant materials ";
  test.after(() => cleanPaymentOperations(prefix));
  const { contractId, payerId } = await paymentFixture(prefix);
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
  list.token(payerId, "PAGADOR");
  const result = await list.read({ aluno: list.token(studentId, "ALUNO") });
  const pagador = list.token(payerId, "PAGADOR");
  const byPayer = await list.read({ pagador });
  assert.deepEqual(byPayer.rows, result.rows);
  assert.ok(page.acquisitions.length > 0);
  for (const sale of page.acquisitions) {
    const row = result.rows.find((item) => item.pedido === list.token(sale.id));
    assert.equal(row?.pagador, pagador);
    assert.equal(row?.contrato, list.token(contractId));
    assert.equal(row?.valor_reais, sale.chargedCents / 100);
    assert.equal(row?.metodo, sale.payment);
  }
  assert.equal(result.total, page.acquisitions.length);
  assert.equal(result.rows[0]?.livros, page.acquiredCount);
  // The label also says the track while another stage of the shared catalog has the same code.
  assert.match(result.rows[0]?.titulos as string, /^T1( · .+)?$/u);
  assert.ok(!JSON.stringify(result).includes("private"));
});

void it("lists a sale made without a contract, with its student and payer", async (test) => {
  const prefix = "Assistant loose materials ";
  test.after(() => cleanPaymentOperations(prefix));
  const { contractId, payerId } = await paymentFixture(prefix);
  const { studentId } = await db.contract.findUniqueOrThrow({ where: { id: contractId } });
  const { orderId } = await db.materialOrder.findFirstOrThrow({ where: { order: { contractId } } });
  await db.order.update({ where: { id: orderId }, data: { contractId: null, payerId } });
  await db.orderBeneficiary.create({ data: { orderId, studentId } });
  try {
    const list = subject({ nome: "lista_materiais", paths: ["finance.studentMaterials"] });
    const [aluno, pagador] = [list.token(studentId, "ALUNO"), list.token(payerId, "PAGADOR")];
    const { rows } = await list.read({ aluno, pagador });
    const row = rows.find((item) => item.pedido === list.token(orderId));
    assert.equal(row?.contrato, null);
    assert.equal(row?.pagador, pagador);
    assert.equal(row?.aluno, aluno);
  } finally {
    await db.orderBeneficiary.deleteMany({ where: { orderId } });
    await db.order.update({ where: { id: orderId }, data: { contractId, payerId: null } });
  }
});
