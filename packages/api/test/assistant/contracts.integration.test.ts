import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { after, it } from "node:test";
import { db } from "@lazuli/db";
import { finance } from "../../src/finance/index.js";
import { ADMIN } from "../support/finance-test-support.js";
import {
  paymentFixture,
  cleanPaymentOperations,
  PAYMENT_NOW,
} from "../support/payment-operation.js";
import { subject } from "./subject.js";

const prefix = "Assistant contracts ";
void after(() => cleanPaymentOperations(prefix));
void it("matches contracts for the selected payer and excludes private fields", async () => {
  const { payerId, contractId } = await paymentFixture(prefix);
  await paymentFixture(prefix);
  await db.contract.update({
    where: { id: contractId },
    data: {
      terminationCommandId: randomUUID(),
      terminationFingerprint: "test",
      terminationSnapshot: {},
      endsOn: new Date("2026-12-31"),
      terminatedAt: new Date("2026-06-03T01:00:00Z"),
    },
  });
  const list = subject({
    nome: "lista_contratos",
    paths: ["finance.listContracts", "finance.listEnrollments"],
  });
  await list.check("observacoes", true);
  const page = await finance(db, ADMIN.id).listContracts({ page: 1, payerId, now: PAYMENT_NOW });
  const result = await list.read({ pagador: list.token(payerId, "PAGADOR") });
  assert.equal(result.total, page.total);
  assert.equal(result.rows[0]?.inicio, page.rows[0]?.startsOn);
  assert.equal(result.rows[0]?.fim, page.rows[0]?.endsOn);
  assert.match(result.meaning ?? "", /de e ate.*acordo.*inicio.*fim/u);
  const [row] = page.rows;
  assert.ok(row);
  assert.equal(result.rows[0]?.situacao, row.status);
  assert.equal(row.serviceStatus, "ENDED");
  assert.equal(result.rows[0]?.vigencia, row.serviceStatus);
  assert.equal(result.rows[0]?.rescisao, "2026-06-02");
  const active = await list.read({ vigencia: "ACTIVE", pagador: list.token(payerId) });
  assert.equal(active.total, 0);
  assert.equal(result.rows[0]?.mensalidade_reais, row.monthlyAmountCents / 100);
});
