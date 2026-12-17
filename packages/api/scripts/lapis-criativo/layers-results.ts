import { calculate } from "../../src/assistant/calculation/index.js";
import type { Input } from "../../src/assistant/calculation/contract.js";
import type { Proof } from "./layers-zero.js";
import type { Column, Result, Results, Row } from "../../src/assistant/result.js";

/*
 * Invented results for the examples: what the lists would give once grouped, and the calculations
 * over them, which run through the tool itself. Nothing here comes from the school.
 */
type Read = { name: string; from: string; to: string; filters?: Record<string, string> };
type Cells = readonly (string | number | null)[];
type Given = {
  columns: readonly Column[];
  rows: readonly Cells[];
  read: Read;
  /** The list itself, as it was read, instead of something calculated from it. */
  listed?: true;
};
type Call = { ids: string[]; sql: string } | { ids: string[]; steps: string };
export type Material = {
  given: readonly Given[];
  calls: readonly Call[];
  after?: readonly Given[];
};

const text = (name: string): Column => ({ name, type: "text" });
const reais = (name: string): Column => ({ name, type: "number", unit: "reais" });
const number = (name: string): Column => ({ name, type: "number" });
const mes: Column = { name: "mes", type: "text", unit: "month" };

const SEMESTER = { from: "2026-07-01", to: "2026-12-31" };
const RECEIPTS: Read = { name: "lista_recebimentos", ...SEMESTER };
const monthly: Given = {
  columns: [mes, reais("recebido_reais"), reais("liquido_reais")],
  rows: [
    ["2026-07", 61_240.5, 59_310.2],
    ["2026-08", 54_890, 53_120.75],
    ["2026-09", 47_320.4, 45_980.1],
    ["2026-10", 52_615, 50_870.3],
    ["2026-11", 49_780.9, 48_105],
    ["2026-12", 21_430, 20_790.6],
  ],
  read: RECEIPTS,
};
const before: Given = {
  columns: [mes, reais("recebido_reais")],
  rows: [
    ["2026-01", 58_100],
    ["2026-02", 51_240.3],
    ["2026-03", 45_900],
    ["2026-04", 46_310.8],
    ["2026-05", 44_120.5],
    ["2026-06", 43_875],
  ],
  read: { name: "lista_recebimentos", from: "2026-01-01", to: "2026-06-30" },
};
const students: Given = {
  columns: [mes, number("alunos")],
  rows: [
    ["2026-08", 212],
    ["2026-09", 219],
    ["2026-10", 224],
    ["2026-11", 221],
    ["2026-12", 217],
  ],
  read: { name: "lista_presencas", from: "2026-08-01", to: "2026-12-17" },
};
/** One row for each enrollment, and none in October. */
const enrollments: Given = {
  columns: [mes, text("matricula")],
  rows: (
    [
      ["2026-07", 38],
      ["2026-08", 21],
      ["2026-09", 6],
      ["2026-11", 4],
      ["2026-12", 2],
    ] as const
  ).flatMap(([month, count]) =>
    Array.from({ length: count }, (_row, at) => [month, `MATRICULA_${month}_${String(at)}`]),
  ),
  listed: true,
  read: { name: "lista_matriculas", ...SEMESTER, filters: { transferencia: "não" } },
};
const classes: Given = {
  columns: [mes, text("turma"), number("frequencia_pct")],
  rows: ["2026-08", "2026-09", "2026-10", "2026-11"].flatMap((month, index) =>
    [94, 88, 79, 71].map((base, at) => [
      month,
      `TURMA_00${String(at + 1)}`,
      base - index * (at + 1),
    ]),
  ),
  read: { name: "lista_presencas", from: "2026-08-01", to: "2026-11-30" },
};
const school: Given = {
  columns: [mes, number("escola_pct")],
  rows: [
    ["2026-08", 85.2],
    ["2026-09", 83.1],
    ["2026-10", 80.4],
    ["2026-11", 77.9],
  ],
  read: { name: "lista_presencas", from: "2026-08-01", to: "2026-11-30" },
};
const marks: Given = {
  columns: [text("aluno"), number("faltas"), number("nota_media")],
  rows: [9.4, 8.8, 9.1, 8.2, 8.5, 7.9, 7.1, 7.6, 6.4, 6.8, 5.9, 5.2].map((grade, index) => [
    `ALUNO_${String(index + 1).padStart(3, "0")}`,
    Math.floor(index * 0.8),
    grade,
  ]),
  read: { name: "lista_notas", ...SEMESTER },
};
const METHODS = [
  ["PIX", 0.52],
  ["CREDIT", 0.31],
  ["BOLETO", 0.17],
] as const;
const CENTS = 100;
const byMethod: Given = {
  columns: [mes, text("metodo"), reais("recebido_reais")],
  rows: monthly.rows.flatMap(([month, received]) =>
    METHODS.map(([method, share]) => [
      month ?? null,
      method,
      Math.round(Number(received) * share * CENTS) / CENTS,
    ]),
  ),
  read: RECEIPTS,
};
const late = (
  name: string,
  values: readonly number[],
  filters?: Record<string, string>,
): Given => ({
  columns: [mes, number(name)],
  rows: values.map((value, index) => [`2026-${String(index + 7).padStart(2, "0")}`, value]),
  read: {
    name: "lista_parcelas",
    from: SEMESTER.from,
    to: "2026-12-16",
    ...(filters ? { filters } : {}),
  },
});

const WHOLE = "SELECT AVG(recebido_reais) AS media_reais FROM r1 WHERE mes < '2026-12'";
const MOVING =
  "SELECT mes, recebido_reais, CASE WHEN ROW_NUMBER() OVER (ORDER BY mes) >= 3 THEN AVG(recebido_reais) OVER (ORDER BY mes ROWS BETWEEN 2 PRECEDING AND CURRENT ROW) END AS media_movel_reais FROM r1 ORDER BY mes";
const TREND =
  "WITH s AS (SELECT COUNT(*) AS n, SUM(faltas) AS sx, SUM(nota_media) AS sy, SUM(faltas * nota_media) AS sxy, SUM(faltas * faltas) AS sxx FROM r1), c AS (SELECT (n * sxy - sx * sy) / (n * sxx - sx * sx) AS b, sx, sy, n FROM s) SELECT DISTINCT r1.faltas AS faltas, (c.sy - c.b * c.sx) / c.n + c.b * r1.faltas AS nota_tendencia FROM r1, c ORDER BY r1.faltas";
const index = (from: string, [column, as]: readonly [string, string]): string =>
  `SELECT mes, 100.0 * ${column} / NULLIF(FIRST_VALUE(${column}) OVER (ORDER BY mes), 0) AS ${as} FROM ${from} WHERE mes >= '2026-08' ORDER BY mes`;

export const materials: Readonly<Record<string, Material>> = {
  "barras-e-linha": { given: [monthly], calls: [] },
  "media-e-melhor-mes": { given: [monthly], calls: [{ ids: ["r1"], sql: WHOLE }] },
  "media-movel": { given: [monthly], calls: [{ ids: ["r1"], sql: MOVING }] },
  meta: { given: [monthly], calls: [] },
  faixa: {
    given: [classes],
    calls: [
      {
        ids: ["r1"],
        sql: "SELECT mes, MIN(frequencia_pct) AS menor_pct, MAX(frequencia_pct) AS maior_pct FROM r1 GROUP BY mes ORDER BY mes",
      },
    ],
    after: [school],
  },
  "pontos-e-tendencia": { given: [marks], calls: [{ ids: ["r1"], sql: TREND }] },
  "empilhado-e-total": {
    given: [byMethod],
    calls: [
      {
        ids: ["r1"],
        sql: "SELECT mes, SUM(recebido_reais) AS recebido_reais FROM r1 GROUP BY mes ORDER BY mes",
      },
    ],
  },
  semestres: { given: [monthly, before], calls: [{ ids: ["r1"], sql: WHOLE }] },
  "turma-e-escola": {
    given: [
      late("vencido_pct", [4, 6.5, 9.2, 14.8, 21.3, 30.1], { turma: "TURMA_001" }),
      late("vencido_pct", [3.1, 4.2, 6, 8.4, 12.9, 22.7]),
    ],
    calls: [],
  },
  paineis: {
    given: [monthly, enrollments],
    calls: [
      {
        ids: ["r2"],
        steps: JSON.stringify([{ op: "group", by: ["mes"], metrics: { matriculas: "count" } }]),
      },
    ],
  },
  indice: {
    given: [monthly, students],
    calls: [
      { ids: ["r1"], sql: index("r1", ["recebido_reais", "receita_indice"]) },
      { ids: ["r2"], sql: index("r2", ["alunos", "alunos_indice"]) },
    ],
  },
};

function resultOf({ columns, rows, read, listed }: Given, id: string): Result {
  const { name, from, to, filters } = read;
  const named = rows.map((cells): Row =>
    Object.fromEntries(columns.map((column, at) => [column.name, cells[at] ?? null])),
  );
  const shape = { columns: [...columns], rows: named, total: named.length, cut: false };
  if (listed) return { ...shape, name, filters: { de: from, ate: to, ...filters } };
  return {
    ...shape,
    name: "calcular",
    filters: {},
    additive: columns.filter((column) => column.unit === "reais").map((column) => column.name),
    coverage: [{ id, name, filters: { de: from, ate: to, ...filters } }],
  };
}

/** The results of an example, `r1` onwards, with its calculations done. */
export async function resultsFor(
  example: string,
): Promise<{ results: Results; proof: (id: string) => Proof }> {
  const material = materials[example];
  if (!material) throw new Error("No material for " + example);
  const results: Results = new Map();
  const next = (): string => "r" + String(results.size + 1);
  for (const given of material.given) results.set(next(), resultOf(given, next()));
  const calls = new Map<string, Input>();
  for (const call of material.calls) {
    const input = { ...call, motor: "sql" in call ? "sql" : "steps" };
    const id = next();
    calls.set(id, input);
    results.set(id, await calculate(input, { results, engine: "ladder" }));
  }
  for (const given of material.after ?? []) results.set(next(), resultOf(given, next()));
  return {
    results,
    proof: (id) => {
      const call = calls.get(id);
      const [from] = Array.isArray(call?.ids) ? call.ids : [];
      return { call, source: typeof from === "string" ? results.get(from) : undefined };
    },
  };
}
