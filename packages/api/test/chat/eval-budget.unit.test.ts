import assert from "node:assert/strict";
import { it } from "node:test";
import { spending } from "./eval/spending.js";
void it("debita antes de cada chamada, inclusive reparo e juiz", async () => {
  const budget = spending({ cap: 1, reserve: 0.5 });
  let calls = 0;
  const send = budget.guard(() => {
    calls++;
    assert.equal(budget.total(), calls * 0.5);
    return Promise.resolve(new Response());
  });
  await send("https://example.invalid");
  await send("https://example.invalid");
  await assert.rejects(send("https://example.invalid"), /Orçamento esgotado/u);
  assert.equal(calls, 2);
  budget.settle(0.25, 2);
  assert.equal(budget.total(), 0.25);
});

void it("mantém a reserva se o transporte falha ou a contagem de chamadas diverge", async () => {
  const budget = spending({ cap: 1, reserve: 0.5 });
  const send = budget.guard(() => Promise.reject(new Error("Falha simulada")));
  await assert.rejects(send("https://example.invalid"), /Falha simulada/u);
  assert.equal(budget.settle(null, 1), 0.5);
  await assert.rejects(send("https://example.invalid"), /Falha simulada/u);
  assert.equal(budget.settle(0, 0), 0.5);
  await assert.rejects(send("https://example.invalid"), /Orçamento/u);
});
