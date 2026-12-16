import { test } from "node:test";
import assert from "node:assert/strict";
import { attachCounts, proofAccess } from "./proofs.js";

test("payment and expense proofs require distinct product capabilities", () => {
  for (const [role, receivables, expenses] of [
    ["ADMIN", true, true],
    ["COORDINATOR", true, false],
    ["SECRETARY", false, false],
  ] as const) {
    const actor = { role, client: "chat" as const };
    for (const name of ["lista_pagamentos", "lista_recebimentos", "lista_parcelas"])
      assert.equal(proofAccess(actor, name), receivables);
    for (const name of ["lista_despesas", "lista_saidas"])
      assert.equal(proofAccess(actor, name), expenses);
  }
});

test("allocations repeat only the proof count and presence for their payment", () => {
  const rows = [{ pagamento: "p1" }, { pagamento: "p1" }, { pagamento: "p2" }];
  const result = attachCounts(rows, "pagamento", new Map([["p1", 2]]));
  assert.deepEqual(result, [
    { pagamento: "p1", tem_comprovante: true, quantidade_comprovantes: 2 },
    { pagamento: "p1", tem_comprovante: true, quantidade_comprovantes: 2 },
    { pagamento: "p2", tem_comprovante: false, quantidade_comprovantes: 0 },
  ]);
});
