import assert from "node:assert/strict";
import { it } from "node:test";
import {
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
  sql,
} from "kysely";
import {
  compileExpressions,
  type ExpressionFact,
  type Node,
} from "../../../src/agent-data/query/expressions/index.js";

const db = new Kysely<object>({
  dialect: {
    createAdapter: () => new PostgresAdapter(),
    createDriver: () => new DummyDriver(),
    createIntrospector: (database) => new PostgresIntrospector(database),
    createQueryCompiler: () => new PostgresQueryCompiler(),
  },
});
const money = "parcela.previsto";
const people = "parcela.pagadores";
const fact = {
  measures: [
    { name: money, unit: "money", aggregation: "sum" },
    { name: people, label: "pagadores distintos", unit: "people", aggregation: "count_distinct" },
    { name: "taxa", unit: "ratio", aggregation: "ratio" },
  ],
  dimensions: [
    { name: "turma", kind: "entity" },
    { name: "mes", kind: "time" },
  ],
} as const satisfies ExpressionFact;
function compile(expr: Node): {
  sql: string;
  parameters: import("kysely").CompiledQuery["parameters"];
  unit: string;
  formula: string;
} {
  const result = compileExpressions(fact, {
    groupBy: ["turma", "mes"],
    expressions: [{ as: "valor", expr }],
  });
  assert.equal(result.status, "ok");
  const column = result.columns[0];
  assert.ok(column);
  return {
    ...column,
    ...sql`select ${column.fragment} order by ${sql.join(result.orderBy)}`.compile(db),
  };
}

void it("compiles all seven aggregates at fact grain and converts cents after summing", () => {
  for (const fn of ["sum", "avg", "min", "max"] as const) {
    const value = compile({ fn, args: [money] });
    assert.equal(value.unit, "money");
    assert.ok(value.sql.includes(`${fn}("parcela.previsto")::numeric / 100`));
  }
  assert.match(
    compile({ fn: "median", args: [money] }).sql,
    /percentile_cont\(0\.5\) within group \(order by "parcela.previsto"\)/u,
  );
  assert.match(compile({ fn: "count", args: [money] }).sql, /count\("parcela.previsto"\)/u);
  assert.match(
    compile({ fn: "count_distinct", args: [people] }).sql,
    /count\(distinct "parcela.pagadores"\)/u,
  );
});
void it("derives units and Portuguese formulas from the same tree", () => {
  const value = compile({ fn: "div", args: [money, people] });
  assert.equal(value.unit, "money_per_person");
  assert.equal(value.formula, "previsto ÷ pagadores distintos, por turma e mês");
  assert.equal(compile({ fn: "div", args: [money, money] }).unit, "ratio");
  assert.equal(compile({ fn: "avg", args: [money] }).formula, "média de previsto, por turma e mês");
  assert.equal(compile({ fn: "pct_change", args: [money] }).unit, "ratio");
  assert.equal(
    compile({ fn: "share", args: [money] }).formula,
    "participação de previsto por mês no total de cada grupo de turma",
  );
});
const invalid = { status: "invalid", message: "Consulta indisponível." };
void it("uniformly refuses bad units, arity, argument types and unsupported nesting", () => {
  for (const expr of [
    { fn: "sum", args: ["taxa"] },
    { fn: "avg", args: [people] },
    { fn: "add", args: [money, people] },
    { fn: "div", args: [people, money] },
    { fn: "div", args: [money] },
    { fn: "sum", args: [money, people] },
    { fn: "sum", args: [1] },
    { fn: "share", args: [{ fn: "share", args: [money] }] },
    { fn: "pct_change", args: [money] },
    { fn: "ratio", args: ["taxa"] },
    { fn: "max", args: [] },
    { fn: "min", args: [money], extra: true },
    null,
    Infinity,
    "turma",
  ])
    assert.deepEqual(
      compileExpressions(fact, { groupBy: [], expressions: [{ as: "valor", expr }] }),
      invalid,
    );
});
void it("rejects unknown names in every string position and binds numbers without SQL aliases", () => {
  const attack = 'x"); select 12345 --';
  for (const entry of [
    { as: attack, expr: money },
    { as: "valor", expr: attack },
    { as: "valor", expr: { fn: attack, args: [money] } },
    { as: "valor", expr: { fn: "sum", args: [attack] } },
  ]) {
    assert.deepEqual(compileExpressions(fact, { groupBy: [], expressions: [entry] }), invalid);
  }
  assert.deepEqual(
    compileExpressions(fact, {
      groupBy: [attack],
      expressions: [{ as: "valor", expr: money }],
    }),
    invalid,
  );
  const value = compile({ fn: "div", args: [money, 12345] });
  assert.doesNotMatch(value.sql, /12345|valor/u);
  assert.deepEqual(value.parameters, [12345, 2]);
  assert.match(value.sql, /order by "turma" asc nulls last, "mes" asc nulls last/u);
});

void it("refuses duplicate groups and aliases that shadow other outputs or fact fields", () => {
  const entry = { as: "valor", expr: money };
  for (const request of [
    { groupBy: ["mes", "mes"], expressions: [entry] },
    { groupBy: [], expressions: [entry, entry] },
    { groupBy: [], expressions: [{ as: "taxa", expr: money }] },
    { groupBy: ["mes"], expressions: [{ as: "mes", expr: money }] },
  ]) {
    assert.deepEqual(compileExpressions(fact, request), invalid);
  }
});

void it("partitions each window by its other five keys and refuses a seventh dimension", () => {
  const dimensions = [
    ...fact.dimensions,
    ...["turno", "curso", "sala", "trilha", "estagio"].map((name) => ({
      name,
      kind: "category" as const,
    })),
  ];
  const groupBy = dimensions.slice(0, 6).map((field) => field.name);
  const expressions = ["pct_change", "share"].map((fn) => ({
    as: fn,
    expr: { fn, args: [money] },
  }));
  const result = compileExpressions({ ...fact, dimensions }, { groupBy, expressions });
  assert.equal(result.status, "ok");
  const [change, share] = result.columns;
  assert.ok(change && share);
  assert.match(
    change.fragment.compile(db).sql,
    /partition by "turma", "turno", "curso", "sala", "trilha" order by "mes" asc/u,
  );
  assert.match(
    share.fragment.compile(db).sql,
    /partition by "turma", "mes", "turno", "curso", "sala"\)/u,
  );
  assert.equal(
    share.formula,
    "participação de previsto por trilha no total de cada grupo de turma, mês, turno, curso e sala",
  );
  assert.deepEqual(
    compileExpressions({ ...fact, dimensions }, { groupBy: [...groupBy, "estagio"], expressions }),
    invalid,
  );
  assert.deepEqual(
    compileExpressions(
      { ...fact, dimensions },
      { groupBy: ["turma", "turno", "curso"], expressions },
    ),
    invalid,
  );
});

void it("counts key occurrences without promising distinct people", () => {
  const occurrences = compile({ fn: "count", args: [people] });
  assert.equal(occurrences.unit, "count");
  assert.equal(occurrences.formula, "ocorrências de pagadores, por turma e mês");
  assert.equal(compile({ fn: "count_distinct", args: [people] }).unit, "people");
  assert.deepEqual(
    compileExpressions(fact, {
      groupBy: [],
      expressions: [
        { as: "valor", expr: { fn: "div", args: [money, { fn: "count", args: [people] }] } },
      ],
    }),
    invalid,
  );
});

void it("rejects unknown time grains and names the previous year for ano", () => {
  const calendar = {
    ...fact,
    dimensions: [
      { name: "ano", kind: "time" },
      { name: "ciclo", kind: "time" },
    ],
  } as const;
  const expressions = [{ as: "crescimento", expr: { fn: "pct_change", args: [money] } }];
  assert.deepEqual(compileExpressions(calendar, { groupBy: ["ciclo"], expressions }), invalid);
  const result = compileExpressions(calendar, { groupBy: ["ano"], expressions });
  assert.equal(result.status, "ok");
  assert.equal(
    result.columns[0]?.formula,
    "variação percentual de previsto em relação ao ano anterior, por ano",
  );
});

void it("refuses share over both declared and derived ratios", () => {
  for (const base of ["taxa", { fn: "div", args: [money, money] }]) {
    assert.deepEqual(
      compileExpressions(fact, {
        groupBy: ["turma"],
        expressions: [{ as: "parte", expr: { fn: "share", args: [base] } }],
      }),
      invalid,
    );
  }
});
