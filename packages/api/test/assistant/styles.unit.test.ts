import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChartStyle, TableStyle } from "../../src/assistant/answer.js";
import { decodeResponse } from "../../src/assistant/recover.js";
import { calculate } from "../../src/assistant/calculation/index.js";
import { decode, type Decoded } from "../../src/assistant/parts.js";
import type { Result, Row } from "../../src/assistant/result.js";
import { SourceError } from "../../src/assistant/sources/contract.js";
import { input } from "../../src/assistant/http.js";

const rows = [1, 2, 9].map((valor, index) => ({
  valor,
  grupo: String(index),
  serie: "A",
  idade: 12,
}));
function result(data: Row[] = rows): Result {
  return {
    name: "lista_turmas",
    total: data.length,
    rows: data,
    columns: [
      { name: "valor", type: "number", unit: "reais" },
      { name: "idade", type: "number", unit: "years" },
      { name: "grupo", type: "text" },
      { name: "serie", type: "text" },
      { name: "situacao", type: "text" },
    ],
    filters: {},
    cut: false,
  };
}
const style: ChartStyle = {
  sort: "value-desc",
  top: null,
  labels: "both",
  legend: "hidden",
  reference: "mean",
  palette: "sequential",
  subtitle: "ALUNO_001",
  highlight: ["1"],
};
const chart = {
  type: "chart",
  width: "half",
  form: "bar",
  title: "Valores",
  result: "r1",
  ["x"]: "grupo",
  ["y"]: "valor",
  extra: [],
  split: null,
  style,
};
const tableStyle: TableStyle = {
  sort: { column: "valor", direction: "desc" },
  rows: 4,
  totals: ["valor"],
  bars: ["valor"],
  emphasis: "valor",
  groupBy: "grupo",
  density: "compact",
};
const table = {
  type: "table",
  result: "r1",
  width: "half",
  title: "Resumo",
  columns: ["grupo", "valor", "idade"],
  style: tableStyle,
};
const item = {
  result: "r1",
  column: "valor",
  label: "ALUNO_001",
  compare: { result: "r2", column: "valor", label: "Antes" },
};
const numbers = { type: "numbers", width: "full", items: [item] };
function read(piece: object, source = result()): Promise<Decoded> {
  const conversation = {
    result: (id: string) => {
      if (id === "r1") return Promise.resolve(source);
      if (id === "r2") return Promise.resolve(result([{ valor: 0.1, idade: 15 }]));
      return Promise.reject(new SourceError("Unavailable"));
    },
    deliver: (text: string) =>
      Promise.resolve({
        text: text.replaceAll("ALUNO_001", "Ana"),
        unknown: text.includes("ALUNO_999") ? ["ALUNO_999"] : [],
      }),
  };
  return decode(JSON.stringify({ parts: [{ type: "text", text: "Resumo" }, piece] }), {
    conversation,
    results: new Map(),
  });
}

void test("computes references from all rows without putting them or resolved names in history", async () => {
  const mean = await read({ ...chart, style: { ...style, top: 1 } });
  assert.deepEqual(mean.answer[1], {
    ...chart,
    measureTotals: { valor: 12 },
    style: { ...style, top: 1, subtitle: "Ana" },
    referenceValue: 4,
  });
  assert.doesNotMatch(mean.masked, /referenceValue|Ana/);
  const median = await read(
    { ...chart, style: { ...style, reference: "median" } },
    result(rows.slice(1)),
  );
  assert.equal(median.answer[1]?.type === "chart" && median.answer[1].referenceValue, 5.5);
  const unknown = await read({ ...chart, style: { ...style, subtitle: "ALUNO_999" } });
  assert.ok(unknown.unknown);
});
void test("projects numbers and differences from two one-row results in the same unit", async () => {
  const decoded = await read(numbers, result([{ valor: 0.3 }]));
  assert.deepEqual(decoded.answer[1], {
    ...numbers,
    items: [
      {
        ...item,
        label: "Ana",
        value: 0.3,
        unit: "reais",
        compare: { ...item.compare, value: 0.1, unit: "reais" },
        difference: 0.2,
      },
    ],
  });
  assert.doesNotMatch(decoded.masked, /difference|value|Ana/);
});
void test("projects additive totals over the complete table before pagination", async () => {
  const decoded = await read(table, result([{ valor: 0.1 }, { valor: 0.2 }]));
  assert.deepEqual(decoded.answer[1], { ...table, totalValues: { valor: 0.3 } });
  assert.doesNotMatch(decoded.masked, /totalValues/);
});
const matrix = Array.from({ length: 24 }, (_value, index) => String(index));
const cells = matrix.flatMap((grupo) => matrix.map((serie) => ({ grupo, serie, valor: 1 })));
const heat = { ...chart, form: "heatmap", split: "serie", style: null };
void test("accepts and reads an entire 24 by 24 heatmap", async () => {
  const decoded = await read(heat, result(cells));
  assert.deepEqual(decoded.answer[1], { ...heat, measureTotals: { valor: 576 } });
  assert.ok(
    input.safeParse({
      type: "read",
      conversation: crypto.randomUUID(),
      result: "r1",
      columns: ["grupo", "serie", "valor"],
      offset: 0,
      limit: 576,
    }).success,
  );
});
void test("accepts a payment status palette on payment categories", async () => {
  const piece = {
    ...chart,
    ["x"]: "situacao",
    style: { ...style, palette: "status", highlight: [], subtitle: null, reference: null },
  };
  const decoded = await read(piece, result([{ situacao: "PAID", valor: 1 }]));
  assert.deepEqual(decoded.answer[1], { ...piece, measureTotals: { valor: 1 } });
});
const one = result([{ valor: 1 }]);
const months = result(
  ["2026-01", "2026-02", "2026-03"].map((grupo, index) => ({ grupo, valor: index + 1 })),
);
function monthly(chosen: Partial<ChartStyle>, form = "line"): object {
  const plain = { ...style, sort: "as-given", highlight: [], subtitle: null };
  return { ...chart, form, style: { ...plain, ...chosen } };
}
void test("takes a ranking of months as bars, and a timeline whole", async () => {
  for (const piece of [monthly({ top: 1, sort: "value-desc" }, "bar"), monthly({})]) {
    const decoded = await read(piece, months);
    assert.deepEqual(decoded.problems, []);
  }
});
void test("draws bars and a line of one measure, left alone or repeated in extra", async () => {
  for (const extra of [[], ["valor"]]) {
    const decoded = await read({ ...monthly({}, "combo"), extra }, months);
    assert.deepEqual(decoded.problems, []);
    const [, piece] = decoded.answer;
    assert.deepEqual(piece && "extra" in piece && [piece.form, piece.extra], ["combo", []]);
  }
});
const invalid: [object, RegExp, Result?][] = [
  [{ ...chart, form: "combo", split: "serie" }, /combo/],
  [{ ...chart, form: "stacked-100", extra: ["valor"] }, /repita/],
  [
    { ...chart, form: "stacked-100", split: "serie" },
    /positiva/,
    result([{ grupo: "1", serie: "A", valor: 0 }]),
  ],
  [
    { ...chart, form: "stacked-100", split: "serie" },
    /negativas/,
    result([{ grupo: "1", serie: "A", valor: -1 }]),
  ],
  [{ ...heat, split: null }, /split/],
  [heat, /por célula/, result([{ grupo: "1", serie: "A", valor: null }])],
  [heat, /24/, result([...cells, { grupo: "25", serie: "0", valor: 1 }])],
  [heat, /24/, result([...cells, { grupo: "0", serie: "25", valor: 1 }])],
  [heat, /repetido/, result([...cells, cells[0]!])],
  [{ ...chart, style: { ...style, top: 0 } }, /top/],
  [monthly({ top: 1 }), /todos os períodos/, months],
  [monthly({ sort: "value-desc" }), /todos os períodos/, months],
  [{ ...chart, ["y"]: "idade", style: { ...style, top: 1 } }, /aditivas/],
  [{ ...chart, style: { ...style, highlight: ["1", "2", "3", "4"] } }, /3 categorias/],
  [{ ...chart, style: { ...style, highlight: ["missing"] } }, /existentes/],
  [{ ...chart, style: { ...style, palette: "status" } }, /status/],
  [{ ...chart, style: { ...style, subtitle: "duas\nlinhas" } }, /linha/],
  [{ ...chart, style: { ...style, color: "red" } }, /formato/],
  [{ ...chart, style: { ...style, subtitle: "<b>texto</b>" } }, /linha/],
  [{ ...chart, referenceValue: 1 }, /formato/],
  [{ ...table, style: { ...tableStyle, totals: ["idade"] } }, /aditivas/],
  [{ ...table, style: { ...tableStyle, bars: ["grupo"] } }, /numéricas/],
  [{ ...table, style: { ...tableStyle, groupBy: "serie" } }, /apenas colunas/],
  [{ ...table, style: { ...tableStyle, rows: -1 } }, /rows/],
  [{ ...table, width: "wide" }, /formato/],
  [{ ...numbers, items: [] }, /1 a 4/],
  [{ ...numbers, items: Array.from({ length: 5 }, () => item) }, /1 a 4/],
  [numbers, /uma linha/],
  [{ ...numbers, items: [{ ...item, value: 1 }] }, /formato/, one],
  [{ ...numbers, items: [{ ...item, column: "grupo" }] }, /numérica/, one],
  [
    { ...numbers, items: [{ ...item, compare: { ...item.compare, column: "idade" } }] },
    /mesma unidade/,
    one,
  ],
  [{ ...numbers, items: [{ ...item, result: "r99" }] }, /indisponível/],
];
for (const [index, [piece, reason, source]] of invalid.entries()) {
  void test("refuses unsupported style " + index + " " + reason.source, async () => {
    const decoded = await read(piece, source);
    assert.equal(decoded.answer[1], null);
    assert.match(decoded.problems[0]!, reason);
  });
}
for (const engine of ["sql", "steps"] as const) {
  void test("only combines provably additive " + engine + " measures into Outros", async () => {
    const data = await calculate(
      {
        ids: ["r1"],
        ...(engine === "sql"
          ? { sql: "SELECT grupo, COUNT(*) AS qtd, AVG(idade) AS media FROM r1 GROUP BY grupo" }
          : {
              steps: [
                { op: "group", by: ["grupo"], metrics: { qtd: "count", media: "avg:idade" } },
              ],
            }),
      },
      { results: new Map([["r1", result()]]), engine },
    );
    const piece = { ...chart, ["y"]: "qtd", style: { ...style, top: 1 } };
    const accepted = await read(piece, data);
    assert.deepEqual(accepted.problems, []);
    const rejected = await read({ ...piece, ["y"]: "media" }, data);
    assert.match(rejected.problems[0]!, /aditivas/);
  });
}

void test("answers with numbers alone from three sources in a single totals step", async () => {
  const sources = new Map<string, Result>([
    [
      "r3",
      {
        ...result([{ aluno: "A" }, { aluno: "B" }]),
        name: "lista_alunos",
        columns: [{ name: "aluno", type: "text" }],
      },
    ],
    ["r4", { ...result([{ turma: "C" }]), columns: [{ name: "turma", type: "text" }] }],
    [
      "r5",
      {
        ...result([{ saldo_vencido_reais: 100 }, { saldo_vencido_reais: 50 }]),
        name: "lista_parcelas",
        columns: [{ name: "saldo_vencido_reais", type: "number", unit: "reais" }],
      },
    ],
  ]);
  const metrics = { ativos: "r3:count", turmas: "r4:count", vencido: "r5:sum:saldo_vencido_reais" };
  const summary = await calculate(
    { ids: ["r3", "r4", "r5"], motor: "steps", steps: JSON.stringify([{ op: "totals", metrics }]) },
    { results: sources, engine: "ladder" },
  );
  const items = ["ativos", "turmas", "vencido_reais"].map((column) => ({
    result: "r6",
    column,
    label: column,
    compare: null,
  }));
  const raw = JSON.stringify({ parts: [{ ...numbers, items }] });
  const conversation = {
    result: (id: string) => {
      assert.equal(id, "r6");
      return Promise.resolve(summary);
    },
    deliver: (text: string) => Promise.resolve({ text, unknown: [] }),
  };
  const decoded = await decode(raw, { conversation, results: new Map() });
  assert.deepEqual(decoded.problems, []);
  const [piece] = decoded.answer;
  if (piece?.type !== "numbers") assert.fail("expected numbers");
  assert.deepEqual(
    piece.items.map((entry) => entry.value),
    [2, 1, 150],
  );
  assert.equal(piece.items[2]?.unit, "reais");
  const restored = await decode(decoded.masked, { conversation, results: new Map(), stored: true });
  assert.deepEqual(restored.answer, decoded.answer);
});

async function groupedAmounts(): Promise<Result> {
  return calculate(
    {
      ids: ["r1"],
      steps: [
        {
          op: "group",
          by: ["grupo"],
          metrics: {
            saldo: "sum:valor",
            media: "avg:valor",
            pessoas: "distinct:serie",
            linhas: "count",
          },
        },
      ],
    },
    { engine: "steps", results: new Map([["r1", result()]]) },
  );
}
for (const engine of ["steps", "sql"] as const) {
  void test(
    "keeps additive amounts through a second " + engine + " projection and sorting",
    async () => {
      const sorted = await calculate(
        {
          ids: ["r2"],
          ...(engine === "steps"
            ? {
                steps: [
                  { op: "sort", column: "grupo" },
                  { op: "select", columns: ["grupo", "saldo_reais", "media_reais", "pessoas"] },
                ],
              }
            : {
                sql: "SELECT grupo, saldo_reais AS valor, media_reais, pessoas FROM r2 ORDER BY grupo",
              }),
        },
        { engine, results: new Map([["r2", await groupedAmounts()]]) },
      );
      const name = engine === "steps" ? "saldo_reais" : "valor_reais";
      assert.deepEqual(sorted.additive, [name]);
      const decoded = await read(
        {
          ...table,
          columns: ["grupo", name],
          style: { ...tableStyle, sort: null, bars: [], emphasis: null, totals: [name] },
        },
        sorted,
      );
      const piece = decoded.answer[1];
      assert.deepEqual(piece?.type === "table" && piece.totalValues, { [name]: 12 });
    },
  );
  for (const repeated of [true, false]) {
    void test(
      engine + " join preserves only measures whose rows were not repeated: " + String(repeated),
      async () => {
        const right = result([
          { grupo: "0", valor: 3 },
          { grupo: repeated ? "0" : "1", valor: 4 },
        ]);
        const joined = await calculate(
          {
            ids: ["r2", "r3"],
            ...(engine === "steps"
              ? { steps: [{ op: "join", by: ["grupo"], right: "r3" }] }
              : {
                  sql: "SELECT a.grupo,a.saldo_reais,b.valor FROM r2 a JOIN r3 b ON a.grupo=b.grupo",
                }),
          },
          {
            engine,
            results: new Map([
              ["r2", await groupedAmounts()],
              ["r3", right],
            ]),
          },
        );
        assert.equal(joined.additive?.includes("saldo_reais") ?? false, !repeated);
        assert.ok(joined.additive?.includes("valor_reais"));
      },
    );
  }
}

void test("drops only the average from mixed totals and persists the accepted sum", async () => {
  const amounts = await groupedAmounts();
  const style = {
    ...tableStyle,
    sort: null,
    bars: [],
    emphasis: null,
    totals: ["saldo_reais", "media_reais"],
  };
  const main = { ...table, columns: ["grupo", "saldo_reais", "media_reais"], style };
  const conversation = {
    result: () => Promise.resolve(amounts),
    deliver: (text: string) => Promise.resolve({ text, unknown: [] }),
  };
  const decoded = await decodeResponse(JSON.stringify({ parts: [main] }), {
    conversation,
    results: new Map(),
  });
  const accepted = decoded.answer[0];
  assert.match(JSON.stringify(decoded.answer[1]), /coluna 3 porque médias não se somam/u);
  if (accepted?.type !== "table") assert.fail("expected table");
  assert.deepEqual(accepted.totalValues, { saldo_reais: 12 });
  assert.deepEqual(accepted.style?.totals, ["saldo_reais"]);
  const restored = await decode(decoded.masked, { conversation, results: new Map(), stored: true });
  assert.deepEqual(restored.answer, decoded.answer);
});

void test("a percentage cannot recover additivity by reusing a currency alias", async () => {
  const amounts = await groupedAmounts();
  const projected = await calculate(
    { ids: ["r1"], sql: "SELECT grupo, saldo_reais * 100.0 / 12 AS saldo_reais FROM r1" },
    { engine: "sql", results: new Map([["r1", amounts]]) },
  );
  assert.equal(projected.additive, undefined);
});

void test("explains unverified totals after the monthly comparison, without attributing the request to the reader", async () => {
  const columns = ["mes", "vencido_reais", "a_vencer_reais"];
  const source: Result = {
    ...result([{ mes: "2026-12", vencido_reais: 100, a_vencer_reais: 200 }]),
    name: "calcular",
    columns: columns.map((name) => ({ name, type: name === "mes" ? "text" : "number" })),
  };
  const style = {
    ...tableStyle,
    sort: null,
    groupBy: null,
    emphasis: null,
    bars: columns.slice(1),
    totals: columns.slice(1),
  };
  const main = { ...table, columns, style };
  const intro = { type: "text", text: "Comparação por mês." };
  const conversation = {
    result: () => Promise.resolve(source),
    deliver: (text: string) => Promise.resolve({ text, unknown: [] }),
  };
  const decoded = await decodeResponse(JSON.stringify({ parts: [intro, main] }), {
    conversation,
    results: new Map(),
  });
  assert.deepEqual(decoded.answer, [
    intro,
    { ...main, style: { ...style, totals: [] } },
    {
      type: "text",
      text: "A tabela ficou sem total nas colunas 2 e 3 porque não consegui confirmar que os valores podem ser somados sem repetição.",
    },
  ]);
});
