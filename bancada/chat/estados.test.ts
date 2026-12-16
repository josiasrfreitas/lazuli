import { test } from "node:test";
import assert from "node:assert/strict";
import { states, reposicao, renewal } from "./estados.js";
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

test("por realizar inclui a reserva e o saldo livre", () => {
  assert.deepEqual(reposicao({ minutos: 90, realizados: 30, agendados: 45, pendentes: 15 }), {
    minutos_perdidos: 90,
    minutos_repostos: 30,
    minutos_agendados: 45,
    minutos_livres: 15,
    minutos_por_realizar: 60,
    a_agendar: true,
    compensada: false,
  });
});

test("active registration does not imply enrollment", () => {
  const row = states("lista_alunos", { situacao: "ACTIVE", matricula: null });
  assert.equal(row.cadastro_ativo, true);
  assert.equal(row.matriculado_agora, false);
  assert.equal(states("lista_alunos", { situacao: "INACTIVE" }).cadastro_ativo, false);
});
