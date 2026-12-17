import assert from "node:assert/strict";
import { it, mock } from "node:test";
import { Workspace, type Outcome } from "../../src/assistant/calculation/workspace.js";
import { VerificationUnavailable } from "../../src/assistant/calculation/verification-unavailable.js";
import type { Input } from "../../src/assistant/calculation/contract.js";
import { calculate } from "../../src/assistant/calculation/index.js";
import type { Result, Results, Row } from "../../src/assistant/result.js";

type Charge = {
  parcela: string;
  aluno: string;
  valor_reais: number | null;
  desconto_reais: number;
  data: string;
};
type Sample = { results: Results; charges: Charge[]; attendance: Row[] };
type Stage = { ids: string[]; steps: Input[]; sql: string; reopen?: boolean };
type Chain = {
  stages: Stage[];
  expected: number[];
  narrowed?: number[];
  keepTotal?: boolean;
  unsafe: boolean;
};

function table(name: string, rows: Row[]): Result {
  const columns = Object.keys(rows[0]!).map((field) => ({
    name: field,
    type: columnType(field, rows),
  }));
  return { name, columns, rows, total: rows.length, cut: false, filters: {} };
}
function columnType(field: string, rows: Row[]): "date" | "text" | "number" {
  if (field === "data") return "date";
  return rows.some((row) => typeof row[field] === "number") ? "number" : "text";
}
function fixture(seed: number): Sample {
  let state = seed;
  function next(bound: number): number {
    state = (state * 48271) % 2147483647;
    return state % bound;
  }
  const students = Array.from({ length: 3 + next(3) }, (_value, index) => ({
    aluno: "S" + index,
    turma: "T" + next(2),
  }));
  const charges = students.map(({ aluno }, index) => ({
    parcela: "P" + index,
    aluno,
    valor_reais: index > 1 && next(4) === 0 ? null : 20 + next(90),
    desconto_reais: next(16),
    data: index === 0 || next(2) === 0 ? "2026-02-01T01:00:00Z" : "2026-02-01",
  }));
  const attendance = students.flatMap(({ aluno }) =>
    Array.from({ length: 1 + next(3) }, (_value, index) => ({ aluno, item: index })),
  );
  const results: Results = new Map([
    ["r1", table("installments", charges)],
    ["r2", table("attendance", attendance)],
    ["r3", table("students", students)],
    [
      "r4",
      table("classes", [
        { turma: "T0", turno: "AM" },
        { turma: "T1", turno: "PM" },
      ]),
    ],
  ]);
  return { charges, attendance, results };
}
function stage(steps: Input[], ...[sql, ids = ["r1"]]: [string, string[]?]): Stage {
  return { steps, sql, ids };
}
function sumStep(column = "valor_reais"): Input {
  return { op: "group", by: [], metrics: { total_reais: "sum:" + column } };
}
function total(rows: Charge[], net = false): number {
  return rows.reduce(
    (acc, row) =>
      acc + (row.valor_reais === null ? 0 : row.valor_reais - (net ? row.desconto_reais : 0)),
    0,
  );
}
// The oracle carries an installment identifier through every match. Each
// underlying installment contributes once even if attendance fans out.
function joinedChain(sample: Sample, variant: number): Chain {
  const { charges, attendance } = sample;
  const matches = attendance.flatMap((item) =>
    charges.filter((charge) => charge.aluno === item.aluno),
  );
  const originals = [...new Map(matches.map((row) => [row.parcela, row])).values()];
  const net = variant === 1;
  const reverse = net || variant === 2;
  const ids = reverse ? ["r2", "r1"] : ["r1", "r2"];
  const join = { op: "join", right: ids[1]!, by: ["aluno"] };
  const relation = " FROM " + ids[0] + " JOIN " + ids[1] + " ON r1.aluno=r2.aluno";
  const first = stage(
    [join],
    "SELECT r1.parcela,r1.aluno,r1.valor_reais,r1.desconto_reais,r2.item" + relation,
    ids,
  );
  const reduced = variant === 3;
  const stages = afterJoin(first, variant);
  return {
    stages,
    expected: [total(originals, net)],
    unsafe: !reduced && total(matches, net) !== total(originals, net),
  };
}
function afterJoin(first: Stage, variant: number): Stage[] {
  const amount = "valor_reais";
  if (variant === 1)
    return [
      first,
      stage(
        [
          { op: "diff", column: amount, base: "desconto_reais", as: "net_reais" },
          sumStep("net_reais"),
        ],
        "SELECT SUM(valor_reais-desconto_reais) AS total_reais FROM r5",
        ["r5"],
      ),
    ];
  if (variant === 3)
    return [
      first,
      stage(
        [{ op: "distinct", by: ["parcela", amount] }, sumStep()],
        "SELECT SUM(valor_reais) AS total_reais FROM (SELECT DISTINCT parcela,valor_reais FROM r5)",
        ["r5"],
      ),
    ];
  return [
    { ...first, reopen: variant === 2 },
    stage([sumStep()], "SELECT SUM(valor_reais) AS total_reais FROM r5", ["r5"]),
  ];
}
function simpleChain(sample: Sample, variant: number): Chain {
  const { charges } = sample;
  const expected = total(charges);
  if (variant === 4) {
    const selected = charges.filter((row) => row.data.endsWith("Z"));
    return {
      stages: [
        stage(
          [{ op: "filter", column: "data", test: "eq", value: "2026-01-31" }, sumStep()],
          "SELECT SUM(valor_reais) AS total_reais FROM r1 WHERE data='2026-01-31'",
        ),
      ],
      expected: [total(selected)],
      unsafe: false,
    };
  }
  if (variant === 5)
    return {
      stages: [
        stage(
          [{ op: "filter", column: "aluno", test: "eq", value: "GRUPO_1" }, sumStep()],
          "SELECT SUM(valor_reais) AS total_reais FROM r1 WHERE aluno IN ('S0','S1')",
        ),
      ],
      expected: [total(charges.slice(0, 2))],
      unsafe: false,
    };
  if (variant === 6)
    return {
      stages: [
        stage(
          [
            { op: "join", right: "r3", by: ["aluno"] },
            { op: "join", right: "r4", by: ["turma"] },
            { op: "filter", column: "valor_reais", test: "gt", value: 0 },
            sumStep(),
          ],
          "SELECT SUM(r1.valor_reais) AS total_reais FROM r1 JOIN r3 USING(aluno) JOIN r4 USING(turma) WHERE valor_reais>0",
          ["r1", "r3", "r4"],
        ),
      ],
      expected: [expected],
      unsafe: false,
    };
  return {
    stages: [stage([sumStep()], "SELECT SUM(valor_reais) AS total_reais FROM r1")],
    expected: [expected],
    unsafe: false,
  };
}
const january = (row: Charge): boolean => row.data.endsWith("Z");
function chainFor(sample: Sample, seed: number): Chain {
  const variant = seed % 12;
  if (variant < 4) return joinedChain(sample, variant);
  if (variant < 8) return simpleChain(sample, variant);
  const { charges } = sample;
  if (variant === 8)
    return {
      stages: [
        stage(
          [{ op: "share", column: "valor_reais", as: "pct" }],
          "SELECT 100.0*valor_reais/(SELECT SUM(valor_reais) FROM r1) AS pct FROM r1",
        ),
      ],
      expected: charges.flatMap((row) =>
        row.valor_reais === null ? [] : [(100 * row.valor_reais) / total(charges)],
      ),
      unsafe: false,
    };
  const limit = 1 + (seed % (charges.length - 1));
  const ranked = charges.toSorted(
    (left, right) => (right.valor_reais ?? 0) - (left.valor_reais ?? 0),
  );
  const first = stage(
    [{ op: "sort", column: "valor_reais", direction: "desc", limit: limit }],
    "SELECT * FROM r1 ORDER BY valor_reais DESC LIMIT " + limit,
  );
  first.reopen = variant === 10;
  const kept = ranked.slice(0, limit);
  if (variant === 9)
    return {
      stages: [first, stage([sumStep()], "SELECT SUM(valor_reais) AS total_reais FROM r5", ["r5"])],
      expected: [total(kept)],
      unsafe: false,
    };

  const januaryTotal = total(charges.filter((row) => january(row)));
  return {
    stages: [
      first,
      stage(
        [{ op: "filter", column: "data", test: "eq", value: "2026-01-31" }, sumStep()],
        "SELECT SUM(valor_reais) AS total_reais FROM r5 WHERE data='2026-01-31'",
        ["r5"],
      ),
    ],
    expected: [januaryTotal],
    narrowed: [total(kept.filter((row) => january(row)))],
    unsafe: total(kept.filter((row) => january(row))) !== januaryTotal,
  };
}
function save(result: Result, reopen?: boolean): Result {
  if (!reopen) return result;
  const wire = JSON.stringify(result);
  return JSON.parse(wire) as Result;
}
function compareNumbers(
  result: Result,
  { expected, seed }: { expected: number[]; seed: number },
): void {
  const actual = result.rows
    .map((row) => row.total_reais ?? row.pct)
    .filter((value) => typeof value === "number");
  assert.equal(actual.length, expected.length, "seed " + seed);
  for (const [index, value] of actual.entries())
    assert.ok(Math.abs(value - expected[index]!) < 0.000001, "seed " + seed);
}
const groups = new Map([["GRUPO_1", new Set(["S0", "S1"])]]);
const studentFilter = (value: string): Input => ({
  op: "filter",
  column: "aluno",
  test: "eq",
  value,
});
function savedGroup(sample: Sample, seed: number): Chain {
  const first = seed % 2;

  return {
    stages: [
      {
        ...stage([studentFilter("GRUPO_1"), studentFilter(sample.charges[first]!.aluno)], ""),
        reopen: seed % 4 < 2,
      },
      stage(
        [
          studentFilter("S" + (1 - first)),
          { op: "group", by: [], metrics: { total_reais: "count" } },
        ],
        "",
        ["r5"],
      ),
    ],
    unsafe: true,
    expected: [1],
  };
}
function previousChain(sample: Sample, seed: number): Chain {
  const [first, second] = sample.charges;
  const duplicate = seed % 2 === 0;
  const rows = [{ aluno: first!.aluno }, { aluno: second!.aluno }];
  if (duplicate) rows.push(rows[seed % 4 === 0 ? 0 : 1]!);
  sample.results.set("r2", table("attendance", rows));
  return {
    stages: [
      stage(
        [
          { op: "join", right: "r2", by: ["aluno"] },
          { op: "sort", column: "parcela" },
          { op: "diff", column: "valor_reais", base: "@prev", as: "delta_reais" },
          { op: "group", by: [], metrics: { total_reais: "avg:delta_reais" } },
        ],
        "",
        ["r1", "r2"],
      ),
    ],
    unsafe: duplicate,
    expected: [second!.valor_reais! - first!.valor_reais!],
  };
}
function groupedJoin(sample: Sample, seed: number): Chain {
  const rows = sample.charges.map(({ aluno }) => ({ aluno }));
  const variant = seed % 4;
  if (variant === 1 || variant === 3) rows.shift();
  if (variant >= 2) rows.unshift(rows[0]!);
  sample.results.set("r2", table("attendance", rows));
  return {
    stages: [
      stage(
        [
          { op: "group", by: ["aluno"], metrics: { total_reais: "sum:valor_reais" } },
          { op: "join", right: "r2", by: ["aluno"] },
        ],
        "",
        ["r1", "r2"],
      ),
    ],
    unsafe: false,
    expected: rows.flatMap(
      ({ aluno }) => sample.charges.find((row) => row.aluno === aluno)?.valor_reais ?? [],
    ),
    keepTotal: variant === 0,
  };
}
function expandedChain(sample: Sample, seed: number): Chain {
  const index = Math.floor(seed / 12);
  if (index % 5 === 0) return savedGroup(sample, seed);
  if (index % 5 === 1) return previousChain(sample, seed);
  if (index % 5 === 2) return groupedJoin(sample, seed);
  return chainFor(sample, seed);
}
function checkTotal(out: Result, chain: Chain): void {
  if (chain.keepTotal !== undefined) assert.equal(!!out.totals, chain.keepTotal);
  if (out.totals?.total_reais !== undefined)
    assert.equal(
      out.totals.total_reais,
      out.rows.reduce((sum, row) => sum + Number(row.total_reais), 0),
    );
}
function caseChain({ charges, attendance }: Sample, seed: number): Chain {
  const from = seed % 2 === 0 ? "r1 JOIN r2" : "r2 JOIN r1";
  const sql =
    "SELECT SUM(CASE WHEN item >= 0 THEN valor_reais ELSE 0 END) AS total_reais FROM " +
    from +
    " ON r1.aluno=r2.aluno";
  return {
    stages: [stage([], sql, ["r1", "r2"])],
    expected: [total(charges)],
    unsafe: attendance.some(
      (row) => attendance.filter((other) => other.aluno === row.aluno).length > 1,
    ),
  };
}
function scalarChain(sample: Sample, seed: number): Chain {
  const from = seed % 2 === 0 ? "r2 JOIN t" : "t JOIN r2";
  const selected = sample.charges[seed % 2]!;
  const matches = sample.attendance.filter((row) => row.aluno === selected.aluno);
  sample.results.set("r1", table("installments", [selected]));
  const sql =
    "WITH t AS (SELECT aluno,SUM(valor_reais) AS total_reais FROM r1 GROUP BY aluno) SELECT t.total_reais,r2.item FROM " +
    from +
    " ON t.aluno=r2.aluno";
  return {
    stages: [
      stage([], sql, ["r1", "r2"]),
      stage([], "SELECT SUM(total_reais) AS total_reais FROM r5", ["r5"]),
    ],
    expected: [selected.valor_reais!],
    unsafe: matches.length > 1,
  };
}
function exclusionChain(sample: Sample, seed: number): Chain {
  const predicate = [
    "<> '2026-01-31'",
    "NOT IN ('2026-01-31')",
    "NOT LIKE '2026-01%'",
    "IS NOT '2026-01-31'",
  ][seed % 4]!;
  const sql = "WITH x AS (SELECT * FROM r1 WHERE data " + predicate + ") SELECT * FROM x";
  const expected = sample.charges.filter((row) => january(row)).length;
  return {
    stages: [
      stage([], sql),
      stage([], "SELECT COUNT(*) AS total_reais FROM r5 WHERE data='2026-01-31'", ["r5"]),
    ],
    expected: [expected],
    unsafe: true,
  };
}
function sqlChain(sample: Sample, seed: number): Chain {
  const index = Math.floor(seed / 12) % 5;
  if (index === 1) return caseChain(sample, seed);
  if (index === 2) return scalarChain(sample, seed);
  if (index === 3) return exclusionChain(sample, seed);
  return chainFor(sample, seed);
}
async function sampleOnce(seed: number, engine: "steps" | "sql"): Promise<string> {
  const sample = fixture(seed);
  const chain = engine === "steps" ? expandedChain(sample, seed) : sqlChain(sample, seed);
  let out: Result | undefined;
  try {
    for (const [index, part] of chain.stages.entries()) {
      const { ids } = part;
      out = await calculate(
        { ids, [engine]: part[engine] },
        { results: sample.results, engine, groups },
      );
      sample.results.set("r" + (index + 5), save(out, part.reopen));
    }
  } catch (error) {
    if (!(error instanceof Error) || !/junção|recorte|identidade/iu.test(error.message))
      throw error;
    return chain.unsafe ? "protected" : "refused " + error.message.split(".")[0];
  }
  assert.ok(out);
  checkTotal(out, chain);
  if (chain.narrowed) {
    assert.equal(
      out.meaning,
      "Considera só as linhas de r5, que já era um recorte.",
      "seed " + seed,
    );
    compareNumbers(out, { expected: chain.narrowed, seed });
    return "warned";
  }
  compareNumbers(out, { expected: chain.expected, seed });
  return "correct";
}

for (const engine of ["steps", "sql"] as const) {
  void it(engine + " checks seeded chains against original installment identities", async () => {
    const outcomes = new Set<string>();
    for (let seed = 1200; seed < 1248; seed++) outcomes.add(await sampleOnce(seed, engine));
    assert.ok(outcomes.has("correct"));
    assert.ok(outcomes.has("protected"));
  });
}

// Capture the real auxiliary queries once. Replaying just their answers lets us
// interrupt each position independently, including those after a saved result.
type Attempt = () => Promise<Result>;
type Failure = "timeout" | "load" | "invalid" | "truncated";
function interrupted(response: Outcome, failure: Failure): Outcome {
  if (failure === "truncated") {
    assert.equal(response.status, "ok");
    return { ...response, truncated: true };
  }
  return { status: failure };
}
async function interrupt(
  attempt: Attempt,
  { answers, index, failure }: { answers: Outcome[]; index: number; failure: Failure },
): Promise<void> {
  let position = 0;
  const stub = mock.method(Workspace.prototype, "query", () => {
    const current = position++;
    const reply = structuredClone(answers[current]!);
    return Promise.resolve(current === index ? interrupted(reply, failure) : reply);
  });
  try {
    const outcome = await attempt().catch((error: Error) => error);
    assert.ok(position > index);
    if (index > 0 && (failure === "timeout" || failure === "load")) {
      assert.ok(outcome instanceof VerificationUnavailable);
      assert.equal(outcome.message, "Não consegui conferir este cálculo agora. Tente de novo.");
    } else {
      assert.ok(
        outcome instanceof Error || guarded(outcome),
        "unprotected result after " + failure + " at " + index,
      );
    }
  } finally {
    stub.mock.restore();
  }
}
function guarded(value: Result): boolean {
  return value.partial === true || value.joined === true;
}
async function exercise(attempt: Attempt): Promise<Result | null> {
  const spy = mock.method(Workspace.prototype, "query");
  const value = await attempt().catch(() => null);
  const answers = await Promise.all(spy.mock.calls.map((call) => call.result!));
  spy.mock.restore();
  assert.ok(answers.length > 0);
  for (const [index, answer] of answers.entries()) {
    assert.equal(answer.status, "ok");
    for (const failure of ["timeout", "load", "invalid", "truncated"] as const) {
      await interrupt(attempt, { answers, index, failure });
    }
  }
  return value;
}
async function exerciseSeed(seed: number): Promise<number> {
  let stages = 0;
  const sample = fixture(seed);
  const chain = sqlChain(sample, seed);
  for (const [index, part] of chain.stages.entries()) {
    const value = await exercise(() =>
      calculate(
        { ids: part.ids, sql: part.sql, motor: "sql" },
        { results: sample.results, engine: "ladder", groups },
      ),
    );
    stages++;
    if (!value) break;
    sample.results.set("r" + (index + 5), save(value, part.reopen));
  }
  return stages;
}
void it("fails closed when any SQL query in a generated chain is interrupted", async () => {
  let stages = 0;
  for (let seed = 1200; seed < 1248; seed++) stages += await exerciseSeed(seed);
  assert.ok(stages >= 48);
});
void it("checks failures in totals, installment and derived column probes", async () => {
  const { results } = fixture(1238);
  const summary = await exercise(() =>
    calculate(
      { ids: ["r1"], sql: "SELECT aluno, SUM(valor_reais) AS total_reais FROM r1 GROUP BY aluno" },
      { results, engine: "sql" },
    ),
  );
  assert.ok(summary?.totals);
  await exercise(() =>
    calculate(
      {
        ids: ["r1", "r2"],
        sql: "WITH t AS (SELECT aluno, SUM(valor_reais) AS amount FROM r1 GROUP BY aluno) SELECT SUM(amount) AS total_reais FROM r2 JOIN t USING(aluno)",
      },
      { results, engine: "sql" },
    ),
  );
});
