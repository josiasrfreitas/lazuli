import { test } from "node:test";
import assert from "node:assert/strict";
import { carga } from "./carga.js";
test("carga une sobreposição parcial, reposições simultâneas e preserva dias e docentes", () => {
  const base = { professor: "A", data: "2026-10-01", hora: "14:00", fim: "15:00" };
  const makeup = { ...base, agendamento: "x", tipo: "MAKEUP", hora: "14:30", fim: "15:30" };
  const rows = carga(
    [base, { ...base, professor: "B" }, { ...base, data: "2026-10-02" }],
    [makeup, makeup, { ...makeup, situacao: "CANCELLED", fim: "18:30" }],
  );
  const sum = (key: string) => rows.reduce((s, r) => s + Number(r[key]), 0);
  assert.equal(sum("horas"), 3.5);
  assert.equal(sum("horas_turma"), 3);
  assert.equal(sum("horas_reposicao_fora_da_aula"), 0.5);
  assert.equal(sum("atendimentos_durante_a_aula"), 2);
  for (const key of new Set(rows.map((r) => r.professor + "/" + r.data))) {
    const subset = rows.filter((r) => r.professor + "/" + r.data === key);
    const total = (k: string) => subset.reduce((s, r) => s + Number(r[k]), 0);
    assert.equal(
      total("horas"),
      total("horas_turma") +
        total("horas_reposicao_fora_da_aula") +
        total("horas_teste") +
        total("horas_outros"),
    );
  }
  assert.equal(rows.filter((r) => r.atividades === 3).length, 1);
});
