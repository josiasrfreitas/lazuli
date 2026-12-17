import { it } from "node:test";
import assert from "node:assert/strict";
import { Aliases, createAliasBook } from "../../src/assistant/aliases.js";
import type { ResultWindow } from "../../src/assistant/answer.js";
import type { Column, Coverage, Result, Row } from "../../src/assistant/result.js";
import { page } from "../../src/assistant/window.js";
import { answerText, sourceLabels } from "../../src/assistant/presentation.js";
import { sources } from "../../src/assistant/sources/index.js";
import { installments } from "../../src/assistant/sources/installments.js";
import { visibleSubjects } from "../../src/assistant/subjects.js";

void it("describes every closed category and only the columns the viewer can read", () => {
  const metadata = sourceLabels(
    sources.map((source) => ({
      ...source,
      columns: Object.entries(source.columns)
        .filter(([key]) => key !== "professor")
        .map(([name, column]) => ({ name, ...column })),
    })),
  );
  for (const source of sources) {
    const shown = metadata[source.key];
    assert.ok(shown);
    assert.ok(shown.subject);
    assert.equal(shown.columns.professor, undefined);
    for (const [name, column] of Object.entries(source.columns)) {
      if (name === "professor") continue;
      const display = shown.columns[name];
      assert.ok(display);
      assert.ok(display.label);
      for (const code of column.acceptedValues ?? []) assert.ok(display.values?.[code]);
    }
  }
});

const labels = sourceLabels(
  sources.map((source) => ({
    ...source,
    columns: Object.entries(source.columns).map(([name, column]) => ({ name, ...column })),
  })),
);
const read = (id: string, name: string): Coverage => ({ id, name, filters: {} });
function resultOf(
  columns: Column[],
  { rows = [], coverage }: { rows?: Row[]; coverage?: Coverage[] | undefined } = {},
): Result {
  const name = coverage ? "calcular" : "lista_parcelas";
  const base = { name, columns, rows, total: rows.length, filters: {}, cut: false };
  return coverage ? { ...base, coverage } : base;
}
const text = (name: string): Column => ({ name, type: "text" });
const aliases = new Aliases(createAliasBook(), new Map());
function windowOf(result: Result, direction: "asc" | "desc" = "asc"): ResultWindow {
  const columns = result.columns.map((column) => column.name);
  const sort = { column: columns[0] ?? "", direction };
  return page(
    { conversation: "c", result: "r1", columns, offset: 0, limit: 25, sort },
    { result, aliases, labels },
  );
}

void it("names the columns of a list and of a calculation over it", () => {
  const columns: Column[] = [text("situacao"), { name: "saldo_reais", type: "number" }];
  for (const coverage of [undefined, [read("r1", "lista_parcelas")]]) {
    const shown = windowOf(resultOf(columns, { coverage })).columns;
    assert.deepEqual(
      shown.map((column) => column.label),
      ["Situação", "Falta pagar"],
    );
    assert.equal(shown[0]?.values?.OVERDUE, "Em atraso");
  }
});

void it("reads a joined column by the list it came from", () => {
  const [own, other] = windowOf(
    resultOf([text("situacao"), text("r2_situacao")], {
      coverage: [read("r1", "lista_parcelas"), read("r2", "lista_turmas")],
    }),
  ).columns;
  assert.deepEqual(own?.values, labels.lista_parcelas?.columns.situacao?.values);
  assert.deepEqual(other?.values, labels.lista_turmas?.columns.situacao?.values);
});

void it("leaves a created column to its name but still reads the codes it carries", () => {
  const result = resultOf([text("estado"), { name: "atraso_reais", type: "number" }], {
    coverage: [read("r1", "lista_parcelas")],
  });
  const [state, late] = windowOf(result).columns;
  assert.equal(state?.label, undefined);
  assert.equal(state?.values?.OVERDUE, "Em atraso");
  assert.deepEqual(late, { name: "atraso_reais", type: "number" });
  const pivot: Column = { name: "p0", type: "number", description: "OVERDUE" };
  const over = resultOf([pivot], { coverage: [read("r1", "lista_parcelas")] });
  assert.equal(windowOf(over).columns[0]?.label, "Em atraso");
  // The model's copy of the result is left as it was.
  assert.deepEqual(pivot, { name: "p0", type: "number", description: "OVERDUE" });
});

void it("orders a calculation by the words on screen, not by the stored codes", () => {
  const codes = Object.entries(labels.lista_parcelas?.columns.situacao?.values ?? {});
  const result = resultOf([text("situacao")], {
    rows: codes.map(([situacao]) => ({ situacao })),
    coverage: [read("r1", "lista_parcelas")],
  });
  const words = new Map(codes);
  const shown = windowOf(result).rows.map((row) => words.get(String(row.situacao)) ?? "");
  assert.deepEqual(
    shown,
    shown.toSorted((left, right) => left.localeCompare(right, "pt-BR")),
  );
});

void it("names only the subjects this person can ask about, and each new one by itself", () => {
  assert.deepEqual(
    visibleSubjects({ role: "SYSTEM_ADMIN" }),
    sources.map((source) => source.key),
  );
  const receipts = { ...installments, key: "lista_recebimentos" };
  assert.ok(visibleSubjects({ role: "ADMIN" }, [...sources, receipts]).includes(receipts.key));
  // Money stays out for who cannot read it.
  const operations = visibleSubjects({ role: "SECRETARY" });
  for (const key of [
    "lista_alunos",
    "lista_turmas",
    "lista_matriculas",
    "lista_presencas",
    "lista_aulas",
    "lista_horarios",
    "lista_agendamentos",
    "lista_reposicoes",
    "lista_notas",
    "lista_calendario",
    "lista_movimentos",
    "lista_intervencoes",
    "lista_acompanhamentos",
    "lista_ocorrencias",
    "lista_destinos",
  ])
    assert.ok(operations.includes(key));
  for (const role of ["SECRETARY", "COORDINATOR"] as const) {
    const visible = visibleSubjects({ role });
    assert.ok(!visible.includes("lista_professores"));
    assert.ok(!visible.includes("lista_carga"));
  }
  assert.ok(!operations.includes("lista_parcelas"));
});

void it("uses visible labels only for unambiguous identifiers and removes filter annotations", () => {
  const show = answerText(labels);
  assert.equal(
    show("Ativos (matriculado_agora=true). Hoje (`matriculado_agora=true`)."),
    "Ativos. Hoje.",
  );
  assert.equal(show("tipo, turma e pagador (tipo = TUITION)."), "tipo, turma e pagador.");
  assert.equal(
    show("saldo_reais (TUITION) e matriculado_agora"),
    "Falta pagar (Mensalidade) e Matriculado agora",
  );
  const plain = "matriculado, tipo, turma, pagador, ALUNO_001, áTUITION, X_TUITION (x=1)";
  assert.equal(show(plain), plain);
  assert.equal(answerText({})("saldo_reais (TUITION)"), "saldo_reais (TUITION)");
});
