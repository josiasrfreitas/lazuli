import assert from "node:assert/strict";
import { it } from "node:test";
import { randomUUID } from "node:crypto";
import { db } from "@lazuli/db";
import { finance } from "../../src/finance/index.js";
import { ADMIN } from "../support/finance-test-support.js";
import {
  paymentFixture,
  cleanPaymentOperations,
  PAYMENT_NOW,
} from "../support/payment-operation.js";
import { Aliases, createAliasBook, directory } from "../../src/assistant/aliases.js";
import { agreements } from "../../src/assistant/sources/agreements.js";
import { subject } from "./subject.js";

void it("keeps agreement balances aligned with the installment screen and omits reasons", async (test) => {
  const prefix = "Assistant agreements ";
  const { installmentId, payerId } = await paymentFixture(prefix);
  test.after(async () => {
    await db.installmentAgreement.deleteMany({ where: { installmentId } });
    await cleanPaymentOperations(prefix);
  });
  await db.installmentAgreement.create({
    data: {
      installmentId,
      commandId: randomUUID(),
      commandFingerprint: "test",
      effectiveDate: PAYMENT_NOW,
      previousDueDate: new Date("2026-01-31"),
      previousChargesCents: 0,
      reductionCents: 0,
      previousBalanceCents: 100000,
      actorId: ADMIN.id,
      actorName: "test",
      reason: "private",
    },
  });
  const aliases = new Aliases(createAliasBook(), await directory(db, [agreements]));
  assert.match(aliases.token(ADMIN.id), /^COLABORADOR_\d+$/u);
  const list = subject({
    nome: "lista_acordos",
    paths: ["finance.listContracts", "finance.installments"],
  });
  await list.check("motivo", true);
  const page = await finance(db, ADMIN.id).installments(
    { view: "all", page: 1, pageSize: 25, payerId },
    PAYMENT_NOW,
  );
  assert.equal(page.view, "all");
  const result = await list.read({ pagador: list.token(payerId) });
  assert.equal(result.total, page.total);
  const [row] = page.rows;
  assert.ok(row);
  assert.equal(result.rows[0]?.saldo_reais, row.collectibleBalanceCents / 100);
  assert.equal(result.rows[0]?.mensalidades_abertas_reais, 0);
  assert.ok(!JSON.stringify(result).includes("private"));
});
