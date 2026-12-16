import { test } from "node:test";
import assert from "node:assert/strict";
import { calcular as execute, infer } from "./index.js";
import type { Row, Results, Calcular } from "../chat/contract.js";
const calcular: Calcular = (input, results, engine) =>
  execute(
    engine === "ladder" ? input : { ids: input.ids, [engine]: input[engine] },
    results,
    engine,
  );
function fixture(...tables: Row[][]): Results {
  return new Map(
    tables.map((rows, i) => [
      "r" + (i + 1),
      {
        rows,
        columns: infer(rows, Object.keys(rows[0]!), []),
        total: rows.length,
        cut: false,
        filters: {},
        name: "fixture",
      },
    ]),
  );
}
const data = fixture(
  [
    { turma: "T", aluno: "A", mes: "01", dia: "ter", valor: 20 },
    { turma: "T", aluno: "A", mes: "02", dia: "ter", valor: 60 },
  ],
  [
    { aluno: "A", faltas: 3 },
    { aluno: "B", faltas: 1 },
  ],
);
for (const engine of ["sql", "steps"] as const) {
  const run = async (sql: string, steps: unknown[], results = data) =>
    calcular({ ids: [...results.keys()], sql, steps: JSON.stringify(steps) }, results, engine);
  test(engine + " pivô de dois a quatro eixos", async () => {
    for (let i = 1; i <= 3; i++) {
      const by = ["aluno", "turma", "dia"].slice(0, i);
      const result = await run(
        "SELECT " +
          by.join(",") +
          ", SUM(CASE WHEN mes='01' THEN valor END) AS p0, SUM(CASE WHEN mes='02' THEN valor END) AS p1 FROM r1 GROUP BY " +
          by.join(","),
        [{ op: "pivot", by, axis: "mes", metric: "sum:valor" }],
      );
      assert.equal(result.rows.length, 1);
      assert.deepEqual([result.rows[0]?.p0, result.rows[0]?.p1], [20, 60]);
      if (engine === "steps") assert.equal(result.columns.at(-1)?.description, "02");
    }
  });
  test(engine + " totais independentes de recebimentos e faltas", async () => {
    const result = await run(
      "SELECT (SELECT SUM(valor) FROM r1) AS caixa, (SELECT SUM(faltas) FROM r2) AS ausencias",
      [{ op: "totals", metrics: { caixa: "r1:sum:valor", ausencias: "r2:sum:faltas" } }],
    );
    assert.deepEqual(result.rows, [{ caixa: 80, ausencias: 4 }]);
  });
  test(engine + " junções por aluno, turma, contrato, mês e dia", async () => {
    for (const k of ["aluno", "turma", "contrato", "mes", "dia"]) {
      const result = await run(
        "SELECT r1." + k + ",a,b FROM r1 JOIN r2 USING(" + k + ")",
        [{ op: "join", right: "r2", by: [k] }],
        fixture(
          [
            { [k]: "x", a: 1 },
            { [k]: null, a: 3 },
          ],
          [
            { [k]: "x", b: 2 },
            { [k]: "x", b: 3 },
            { [k]: null, b: 0 },
          ],
        ),
      );
      assert.deepEqual(result.rows, [
        { [k]: "x", a: 1, b: 2 },
        { [k]: "x", a: 1, b: 3 },
      ]);
    }
  });
  test(engine + " participação, diferença e variação mensal", async () => {
    const result = await run(
      "SELECT mes,valor,100.0*valor/SUM(valor) OVER() AS pct, valor-LAG(valor) OVER(ORDER BY mes) AS delta, 100.0*valor/LAG(valor) OVER(ORDER BY mes)-100 AS crescimento FROM r1 ORDER BY mes",
      [
        { op: "sort", column: "mes" },
        { op: "share", column: "valor", as: "pct" },
        { op: "diff", column: "valor", base: "@prev", as: "delta" },
        { op: "variation", column: "valor", base: "@prev", as: "crescimento" },
        { op: "select", columns: ["mes", "valor", "pct", "delta", "crescimento"] },
      ],
    );
    assert.deepEqual(result.rows, [
      { mes: "01", valor: 20, pct: 25, delta: null, crescimento: null },
      { mes: "02", valor: 60, pct: 75, delta: 40, crescimento: 200 },
    ]);
  });
  test(engine + " filtro, contagens, média e soma por turma", async () => {
    const result = await run(
      "SELECT turma,COUNT(*) AS n,COUNT(DISTINCT aluno) AS pessoas, AVG(valor) AS media,SUM(valor) AS total FROM r1 WHERE dia='ter' GROUP BY turma",
      [
        { op: "filter", column: "dia", test: "eq", value: "ter" },
        {
          op: "group",
          by: ["turma"],
          metrics: {
            n: "count",
            pessoas: "distinct:aluno",
            media: "avg:valor",
            total: "sum:valor",
          },
        },
      ],
    );
    assert.deepEqual(result.rows, [{ turma: "T", n: 2, pessoas: 1, media: 40, total: 80 }]);
  });
  test(engine + " rejeita cortes e orienta correção de coluna", async () => {
    const missing = fixture([{ dia: "ter" }]);
    await assert.rejects(
      run("SELECT inexistente FROM r1", [{ op: "select", columns: ["inexistente"] }], missing),
      /dia/,
    );
    missing.get("r1")!.cut = true;
    await assert.rejects(run("SELECT * FROM r1", [], missing), /cortado/);
  });
}
for (const engine of ["sql", "steps"] as const) {
  test(engine + " resultados encadeados preservam os dados das leituras", async () => {
    const results = fixture([
      { createdAt: "2026-12-01", valor: 0.1, extra: "fora da projeção" },
      { createdAt: "2026-12-02", valor: 0.2 },
    ]);
    const t = results.get("r1")!;
    t.columns = t.columns.filter((c) => c.name !== "extra");
    const before = structuredClone(t);
    const a = await calcular(
      {
        ids: ["r1"],
        sql: "SELECT * FROM r1 ORDER BY createdAt DESC",
        steps: [{ op: "sort", column: "createdAt", direction: "desc" }],
      },
      results,
      engine,
    );
    assert.deepEqual(t, before);
    assert.equal(a.rows[1]?.extra, undefined);
    results.set("r2", a);
    const b = await calcular(
      {
        ids: ["r2"],
        sql: "SELECT ROUND(SUM(valor),2) AS soma FROM r2",
        steps: [{ op: "group", metrics: { soma: "sum:valor" } }],
      },
      results,
      engine,
    );
    assert.deepEqual(b.rows, [{ soma: 0.3 }]);
  });
  test(engine + " não inventa participação quando o total é zero", async () => {
    const r = await calcular(
      {
        ids: ["r1"],
        sql: "SELECT valor,100.0*valor/SUM(valor) OVER() AS pct FROM r1",
        steps: [{ op: "share", column: "valor", as: "pct" }],
      },
      fixture([{ valor: 0 }, { valor: null }]),
      engine,
    );
    assert.deepEqual(r.rows, [
      { valor: 0, pct: null },
      { valor: null, pct: null },
    ]);
  });
}
test("passos recusam filtro incompatível e argumentos ignorados", async () => {
  for (const step of [
    { op: "filter", column: "valor", test: "eq", value: "20" },
    { op: "group", metrics: { soma: "sum:valor" }, where: { valor: 20 } },
  ]) {
    await assert.rejects(
      async () => calcular({ ids: ["r1"], steps: [step] }, data, "steps"),
      /mesmo tipo|aceita apenas/,
    );
  }
});
for (const engine of ["sql", "steps"] as const) {
  test(engine + " total zero para uma leitura vazia sem esquema", async () => {
    const results: Results = new Map([
      ["r1", { columns: [], rows: [], total: 0, cut: false, name: "alunos", filters: {} }],
    ]);
    const result = await calcular(
      {
        ids: ["r1"],
        sql: "SELECT COUNT(*) AS n FROM r1",
        steps: [{ op: "group", metrics: { n: "count" } }],
      },
      results,
      engine,
    );
    assert.deepEqual(result.rows, [{ n: 0 }]);
  });
  test(engine + " participação sobre denominador independente e agrupamento por mês", async () => {
    const result = await calcular(
      {
        ids: ["r1"],
        sql: "SELECT substr(data,1,7) AS mes,SUM(faltas) AS ausentes,SUM(total) AS aulas,100.0*SUM(faltas)/SUM(total) AS pct FROM r1 GROUP BY mes",
        steps: [
          { op: "period", column: "data", unit: "month", as: "mes" },
          { op: "group", by: ["mes"], metrics: { ausentes: "sum:faltas", aulas: "sum:total" } },
          { op: "share", column: "ausentes", base: "aulas", as: "pct" },
        ],
      },
      fixture([
        { data: "2026-12-02", faltas: 1, total: 8 },
        { data: "2026-12-09", faltas: 2, total: 4 },
      ]),
      engine,
    );
    assert.deepEqual(result.rows, [{ mes: "2026-12", ausentes: 3, aulas: 12, pct: 25 }]);
  });
}
for (const engine of ["sql", "steps"] as const) {
  test(engine + " preserva reais ao renomear e não converte duas vezes", async () => {
    const d = fixture([{ saldo_reais: 10000 }, { saldo_reais: 120 }]);
    const r = await calcular(
      {
        ids: ["r1"],
        sql: "SELECT SUM(saldo_reais) AS total FROM r1",
        steps: [{ op: "group", metrics: { total: "sum:saldo_reais" } }],
      },
      d,
      engine,
    );
    assert.deepEqual(r.rows, [{ total_reais: 10120 }]);
    assert.equal(r.columns[0]!.unit, "reais");
  });
}
test("motor combinado permite omitir motivo e explica opções de correção", async () => {
  const run = async (input: Record<string, unknown>) =>
    calcular({ ids: ["r1"], ...input }, data, "ladder");
  assert.equal((await run({ motor: "sql", sql: "SELECT aluno FROM r1" })).total, 2);
  await assert.rejects(
    run({ motor: "steps", steps: [{ op: "sort", column: "valor", semestre: "2026.2" }] }),
    /semestre.*motor sql/,
  );
  await assert.rejects(
    run({ motor: "sql", motivo: "janela", sql: "SELECT ausente FROM r1" }),
    /Coluna inexistente.*ausente.*motor steps/,
  );
  const a = await run({
    motor: "steps",
    steps: '[{"op":"group","by":[],"metrics":{"soma":"sum:valor"}}]',
  });
  const b = await run({
    motor: "sql",
    motivo: "duas tentativas anteriores falharam",
    sql: "SELECT SUM(valor) AS soma FROM r1",
  });
  assert.deepEqual(a.rows, b.rows);
});

for (const engine of ["sql", "steps"] as const) {
  test(engine + " recusa zero de outro recorte, inclusive após derivação", async () => {
    const results = fixture([
      {
        data: "2026-10-09",
        professor: "A",
        turma: "X",
        semestre: "2026.2",
        estagio: "E4",
        situacao: "ativa",
        aluno: "Y",
      },
    ]);
    const t = results.get("r1")!;
    t.name = "lista_presencas";
    t.filters = {
      de: "2026-10-09",
      ate: "2026-10-09",
      professor: "A",
      turma: "X",
      semestre: "2026.2",
      estagio: "E4",
      situacao: "ativa",
    };
    const run = async (id: string, column: string, value: string) =>
      calcular(
        {
          ids: [id],
          sql: "SELECT * FROM " + id + " WHERE " + column + " = '" + value + "'",
          steps: JSON.stringify([{ op: "filter", column, test: "eq", value }]),
        },
        results,
        engine,
      );
    const same = await run("r1", "data", "2026-10-09");
    assert.equal(same.total, 1);
    results.set("r2", same);
    for (const id of ["r1", "r2"]) {
      await assert.rejects(
        run(id, "data", "2026-10-08"),
        /09\/10\/2026.*lista_presencas.*de=2026-10-08 ate=2026-10-08/,
      );
      for (const k of ["professor", "turma", "semestre", "estagio", "situacao"])
        await assert.rejects(run(id, k, "outra"), /Fora do recorte/);
      assert.equal((await run(id, "aluno", "Z")).total, 0);
    }
  });
}
test("SQL composto rejeita apenas zero incompatível e expõe fontes", async () => {
  const results = fixture([{ data: "2026-09-14", aluno: "A" }]);
  results.get("r1")!.filters = { de: "2026-09-14", ate: "2026-09-14" };
  const run = async (sql: string) => calcular({ ids: ["r1"], sql }, results, "sql");
  await assert.rejects(
    run("SELECT COUNT(*) AS n FROM r1 WHERE date(data)='2026-09-13'"),
    /Fora do recorte/,
  );
  const r = await run("SELECT COUNT(*) AS n FROM r1 WHERE data='2026-09-14' OR data='2026-09-13'");
  assert.equal(r.rows[0]?.n, 1);
  assert.equal(r.coverage?.[0]?.filters.de, "2026-09-14");
  await assert.rejects(
    run("SELECT * FROM r1 WHERE data BETWEEN '2026-09-13' AND '2026-09-14'"),
    /Fora do recorte/,
  );
});

test("cobertura estreita no derivado sem alterar a fonte", async () => {
  const results = fixture([
    { data: "2026-02-20", turma: "A" },
    { data: "2026-02-21", turma: "B" },
  ]);
  results.get("r1")!.filters = { de: "2026-02-01", ate: "2026-02-28" };
  const subset = await calcular(
    { ids: ["r1"], sql: "SELECT * FROM r1 WHERE turma='A'" },
    results,
    "sql",
  );
  results.set("r2", subset);
  const steps = JSON.stringify([{ op: "filter", column: "turma", test: "eq", value: "B" }]);
  await assert.rejects(
    async () => calcular({ ids: ["r2"], steps }, results, "steps"),
    /Fora do recorte/,
  );
  assert.equal((await calcular({ ids: ["r1"], steps }, results, "steps")).total, 1);
});
for (const engine of ["steps", "sql"] as const) {
  test(engine + " preserva só as parcelas incluídas no plano calculado", async () => {
    const results = fixture([
      { parcela: "P1", saldo_reais: 30 },
      { parcela: "P2", saldo_reais: 0 },
      { parcela: "P3", saldo_reais: 50 },
    ]);
    const plan = await calcular(
      {
        ids: ["r1"],
        sql: "SELECT SUM(saldo_reais) AS saldo_reais FROM r1 WHERE saldo_reais>0",
        steps: JSON.stringify([
          { op: "filter", column: "saldo_reais", test: "gt", value: 0 },
          { op: "group", by: [], metrics: { saldo_reais: "sum:saldo_reais" } },
        ]),
      },
      results,
      engine,
    );
    assert.deepEqual(plan.parcelas, ["P1", "P3"]);
    results.set("r2", plan);
    const derived = await calcular(
      { ids: ["r2"], sql: "SELECT saldo_reais / 4.0 AS valor FROM r2" },
      results,
      "sql",
    );
    assert.deepEqual(derived.parcelas, plan.parcelas);
  });
}
for (const engine of ["steps", "sql"] as const) {
  test(engine + " mostra o nível nulo e calcula total distinto antes de agrupar", async () => {
    const results = fixture([
      { nivel: "A", aluno: "x", minutos: 20 },
      { nivel: null, aluno: "x", minutos: 10 },
      { nivel: null, aluno: "y", minutos: 30 },
    ]);
    const r = await calcular(
      {
        ids: ["r1"],
        sql: "SELECT nivel,COUNT(DISTINCT aluno) AS alunos,SUM(minutos) AS tempo FROM r1 GROUP BY nivel ORDER BY nivel",
        steps: JSON.stringify([
          {
            op: "group",
            by: ["nivel"],
            metrics: { alunos: "distinct:aluno", tempo: "sum:minutos" },
          },
        ]),
      },
      results,
      engine,
    );
    assert.equal(r.rows.find((row) => row.nivel === "sem nível informado")?.tempo, 40);
    assert.equal(r.total, 2);
    assert.deepEqual({ ...r.totals }, { alunos: 2, tempo: 60 });
  });
}
test("junção não duplica medidas da origem em nenhum motor", async () => {
  const tables = fixture(
    [
      { aluno: "A", valor: 20 },
      { aluno: "B", valor: 20 },
    ],
    [
      { aluno: "A", turma: "X", horas: 2 },
      { aluno: "A", turma: "Y", horas: 3 },
      { aluno: "B", turma: "X", horas: 2 },
    ],
  );
  const ids = ["r1", "r2"];
  const join = { op: "join", right: "r2", by: ["aluno"] };
  for (const fn of ["count", "sum"]) {
    await assert.rejects(
      async () =>
        calcular(
          { ids, steps: [join, { op: "group", metrics: { n: fn + ":valor" } }] },
          tables,
          "steps",
        ),
      /junção repetiu/,
    );
    await assert.rejects(
      async () =>
        calcular(
          { ids, sql: "SELECT " + fn + "(a.valor) AS n FROM r1 a JOIN r2 b ON a.aluno=b.aluno" },
          tables,
          "sql",
        ),
      /junção repetiu/,
    );
  }
  const one = await calcular(
    {
      ids,
      steps: [
        join,
        { op: "distinct", by: ["aluno", "valor"] },
        { op: "group", metrics: { n: "sum:valor" } },
      ],
    },
    tables,
    "steps",
  );
  assert.equal(one.rows[0]?.n, 40);
  const two = await calcular(
    { ids, sql: "SELECT sum(valor) AS n FROM r1 JOIN r2 ON r1.aluno=r2.aluno WHERE turma='X'" },
    tables,
    "sql",
  );
  assert.equal(two.rows[0]?.n, 40);
  const other = await calcular(
    { ids, steps: [join, { op: "group", metrics: { n: "sum:horas" } }] },
    tables,
    "steps",
  );
  assert.equal(other.rows[0]?.n, 7);
});
test("SQL preserva frações em médias, taxas e percentuais e barras em textos", async () => {
  const tables = fixture([
    { valor_reais: 1, ok: 1 },
    { valor_reais: 1, ok: 0 },
    { valor_reais: 2, ok: 0 },
  ]);
  const r = await calcular(
    {
      ids: ["r1"],
      sql: "SELECT SUM(valor_reais)/COUNT(*) AS media, COUNT(DISTINCT ok)/COUNT(*) AS taxa, 100*SUM(ok)/COUNT(*) AS pct, '15/12' AS data,COUNT(*) AS n FROM r1",
    },
    tables,
    "sql",
  );
  assert.deepEqual(r.rows[0], { media: 4 / 3, taxa: 2 / 3, pct: 100 / 3, data: "15/12", n: 3 });
});

test("grupo recorta somente pessoas já presentes no resultado", async () => {
  const prior = fixture([{ aluno: "ALUNO_001" }, { aluno: "ALUNO_002" }]);
  prior.get("r1")!.filters = { aluno: ["ALUNO_001", "ALUNO_002"] };
  const groups = new Map([
    ["GRUPO_001", new Set(["ALUNO_002", "ALUNO_003"])],
    ["GRUPO_002", new Set(["ALUNO_004"])],
  ]);
  const run = async (value: string) =>
    execute(
      {
        ids: ["r1"],
        steps: JSON.stringify([{ op: "filter", column: "aluno", test: "eq", value }]),
      },
      prior,
      "steps",
      groups,
    );
  assert.deepEqual((await run("GRUPO_001")).rows, [{ aluno: "ALUNO_002" }]);
  assert.equal((await run("GRUPO_002")).total, 0);
  await assert.rejects(run("GRUPO_999"), /Grupo desconhecido/);
  assert.equal(prior.get("r1")!.rows.length, 2);
});
