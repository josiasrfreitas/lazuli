import assert from "node:assert/strict";
import { it } from "node:test";
import { planFilters } from "../../src/assistant/sources/filters.js";
import { classes } from "../../src/assistant/sources/classes.js";
import { students } from "../../src/assistant/sources/students.js";
import { createRegistry } from "../../src/assistant/sources/registry.js";

const references = {
  stages: new Map([["E1", "Etapa Inicial"]]),
  token: () => {
    throw new Error("Unexpected database id");
  },
  personRef: (value: string) => (value.startsWith("ALUNO_") ? value : undefined),
  matchesName: (cell: string | number | boolean | null, value: string) => cell === value,
};

void it("combines weekday membership, stage label and typed filters without changing the input", () => {
  const filters = { dias_da_turma: "terça-feira", estagio: "etapa inicial", com_vaga: true };
  const first = { dias_da_turma: "terça, quinta", estagio: "E1", com_vaga: true };
  const plan = planFilters({ source: classes, refs: references }, filters);
  const result = plan.select([
    first,
    { ...first, com_vaga: false },
    { ...first, dias_da_turma: "quinta" },
  ]);
  assert.deepEqual(result.rows, [first]);
  assert.deepEqual(result.filters, { ...filters, estagio: "E1" });
  assert.equal(filters.estagio, "etapa inicial");
});

void it("checks dates, types and filter names even before an empty read", () => {
  const invalid: Record<string, string>[] = [
    { de: "2026-02-29" },
    { de: "2026-01-02", ate: "2026-01-01" },
    { com_vaga: "true" },
    { constructor: "x" },
  ];
  for (const filters of invalid) {
    assert.throws(
      () => planFilters({ source: classes, refs: references }, filters),
      /Use de|Intervalo invertido|Filtro não aplicado/u,
    );
  }
});

void it("matches a person reference only in a declared person column", () => {
  const plan = planFilters({ source: students, refs: references }, { nomeContem: "ALUNO_001" });
  const result = plan.select([{ aluno: "ALUNO_001" }, { aluno: "ALUNO_002" }]);
  assert.deepEqual(result.rows, [{ aluno: "ALUNO_001" }]);
  assert.deepEqual(result.filters, { aluno: "ALUNO_001" });
  assert.throws(
    () =>
      planFilters(
        { source: students, refs: references },
        { campoNome: "turma", nomeContem: "ALUNO_001" },
      ),
    /coluna de pessoa/u,
  );
});

void it("refuses duplicate keys and invalid date axes", () => {
  assert.throws(() => createRegistry([classes, classes]), /Invalid source definition/u);
  assert.throws(
    () => createRegistry([{ ...classes, date: { ...classes.date, column: "turma" } }]),
    /Invalid source definition/u,
  );
});

void it("rejects invalid references in filters even without any matching row", () => {
  for (const filters of [
    { aluno: "ALUNO_Synthetic Example" },
    { nomeContem: "ALUNO_Synthetic Example" },
    { turma: "REF_Synthetic Example" },
  ]) {
    assert.throws(
      () => planFilters({ source: students, refs: references }, filters).select([]),
      /Referência inválida/u,
    );
  }
});
