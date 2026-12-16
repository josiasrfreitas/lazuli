import { test } from "node:test";
import assert from "node:assert/strict";
import { states, renewal } from "./estados.js";
test("elegibilidade, proposta, recusa e publicação são estados diferentes", () => {
  assert.equal(renewal().resposta, "não publicada");
  assert.equal(renewal().tem_proposta, false);
  assert.equal(renewal({ published: [], declined: [] }).tem_proposta, true);
  assert.equal(renewal({ published: [], declined: [] }).resposta, "sem resposta");
  const declined = renewal({ published: [], declined: ["2026-10-01"] });
  assert.equal(declined.publicada, false);
  assert.equal(declined.recusada, true);
  assert.equal(declined.resposta, "recusada");
  const accepted = renewal({ published: ["2026-10-15", "2026-10-01"], declined: [] });
  assert.equal(accepted.publicada, true);
  assert.equal(accepted.publicada_em, "2026-10-01");
  assert.equal(accepted.resposta, "aceita");
});
test("reserva não quita reposição, vencimento passado não prova dívida aberta", () => {
  assert.deepEqual(
    states("lista_reposicoes", { minutos: 90, pendentes: 0, realizados: 0, agendados: 90 }),
    { a_agendar: false, compensada: false },
  );
  assert.deepEqual(states("lista_parcelas", { saldo_reais: 0, dias_atraso: 1 }), {
    em_aberto: false,
    vencida_em_aberto: false,
  });
  assert.deepEqual(states("lista_despesas", { saldo_reais: 15, vencimento: "2026-12-14" }), {
    em_aberto: true,
    vencida_em_aberto: false,
  });
});
