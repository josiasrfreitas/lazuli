import { Lineage } from "./lineage.js";
import { installments } from "./installments.js";
import { metricUnit, units } from "./units.js";

import type { Cell, Result, Row } from "../result.js";
export const guide =
  'steps é um array JSON em texto, iniciado em ids[0]. Exemplos de passos (use só os necessários): {"op":"filter","column":"vagas","test":"gt","value":0} (eq ne gt gte lt lte in contains), {"op":"sort","column":"vagas","direction":"desc","limit":5}, {"op":"select","columns":["turma"]}, {"op":"distinct","by":["aluno"]}, {"op":"join","right":"r2","by":["turma"]} (rightBy opcional, kind inner ou left, colisões r2_nome), {"op":"group","by":["mes"],"metrics":{"total":"sum:valor","n":"count","pessoas":"distinct:aluno","media":"avg:valor"}} (min max também), {"op":"pivot","by":["turma","dia"],"axis":"mes","metric":"sum:valor"}, {"op":"totals","metrics":{"a":"r1:count","b":"r2:sum:valor"}} (fontes originais independentes, primeiro passo), {"op":"share","column":"total","as":"pct"} (percentual, by opcional, base opcional para dividir por outra coluna), {"op":"diff","column":"fim","base":"inicio","as":"delta"} (variation para %, base @prev para linha anterior após sort), {"op":"period","column":"data","unit":"month","as":"mes"} (month YYYY-MM ou weekday MONDAY etc. para datas ISO).';
type Step =
  | { op: "filter"; column: string; test: string; value: Cell | Cell[] }
  | { op: "sort"; column: string; direction?: string; limit?: number }
  | { op: "select"; columns: string[] }
  | { op: "distinct"; by: string[] }
  | { op: "join"; right: string; by: string[]; rightBy?: string[]; kind?: string }
  | { op: "totals"; metrics: Record<string, string> }
  | { op: "group"; by?: string[]; metrics: Record<string, string> }
  | { op: "pivot"; by?: string[]; axis: string; metric: string }
  | { op: "period"; column: string; unit: string; as?: string }
  | {
      op: "share" | "diff" | "variation";
      column: string;
      base?: string;
      by?: string[];
      as?: string;
    };
function check(ok: unknown, hint: string): asserts ok {
  if (!ok) throw Error(hint);
}
const safe = (name: unknown): name is string =>
  typeof name === "string" &&
  /^[a-zA-Z_][a-zA-Z0-9_.]{0,127}$/u.test(name) &&
  !Object.hasOwn(Object.prototype, name);
function pick(row: Row, names: string[]): Row {
  return Object.fromEntries(names.map((n) => [n, row[n] ?? null]));
}
function key(row: Row, names: string[]) {
  return JSON.stringify(names.map((n) => row[n] ?? null));
}
function grouped(rows: Row[], by: string[]) {
  const groups = new Map<string, Row[]>();
  if (!by.length) groups.set("[]", []);
  for (const row of rows) {
    const k = key(row, by);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(row);
  }
  return [...groups.values()];
}
function num(v: Cell | undefined) {
  check(typeof v === "number" && Number.isFinite(v), "Escolha uma medida numérica não nula.");
  return v;
}
function round(v: number) {
  check(
    Number.isFinite(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER,
    "Valor fora do intervalo exato.",
  );
  return Number(v.toFixed(10));
}
function metric(spec: string, names: string[]) {
  check(typeof spec === "string", "Use count ou função:coluna.");
  const [op, col, ...rest] = spec.split(":");
  if (spec === "count") return (rows: Row[]) => rows.length;
  check(
    col &&
      names.includes(col) &&
      !rest.length &&
      ["sum", "avg", "count", "distinct", "min", "max"].includes(op!),
    "Use sum, avg, count, distinct, min ou max sobre uma coluna existente: " + names.join(", "),
  );
  return (rows: Row[]) => {
    const values = rows.map((row) => row[col]).filter((v) => v != null);
    if (op === "distinct") return new Set(values).size;
    if (op === "count") return values.length;
    if (!values.length) return null;
    const numbers = values.map(num);
    if (op === "min") return Math.min(...numbers);
    if (op === "max") return Math.max(...numbers);
    // Sum integer cents when all values have at most two decimal places.
    const cents = numbers.every((v) => Math.round(v * 100) / 100 === v);
    const total = numbers.reduce((a, b) => a + (cents ? Math.round(b * 100) : b), 0);
    if (cents) check(Number.isSafeInteger(total), "Total em centavos excede o intervalo exato.");
    const sum = cents ? total / 100 : total;
    return round(op === "avg" ? sum / numbers.length : sum);
  };
}
function compare(a: Cell, b: Cell) {
  return a === b ? 0 : a === null ? -1 : b === null ? 1 : a < b ? -1 : 1;
}
export function steps(raw: unknown, tables: Result[]) {
  let list: unknown;
  try {
    list = typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    throw Error("Corrija o JSON de steps. Use um array de objetos com op.");
  }
  check(
    Array.isArray(list) && list.length && list.length <= 32,
    "Informe de 1 a 32 passos em um array.",
  );
  const descriptions = new Map<string, string>();
  const first = tables[0]!;
  const known = units(first.columns);
  let grand: Row | undefined;
  let groupKeys: string[] = [];
  let included: string[] | undefined;
  let names = first.columns.map((c) => c.name);
  let lineage = new Lineage();
  let rows = first.rows.map((row) => pick(row, names));
  function source(id: string) {
    const t = tables.find((t) => t.name === id);
    check(t, "Inclua a fonte em ids e use seu nome r1, r2 etc.");
    return t;
  }
  function columns(cols: string[], available = names) {
    check(
      Array.isArray(cols) &&
        cols.every((c) => available.includes(c)) &&
        new Set(cols).size === cols.length,
      "Use colunas sem repetição dentre " + available.join(", "),
    );
    return cols;
  }
  for (const [i, s] of (list as Step[]).entries()) {
    check(s && typeof s.op === "string", "Cada passo precisa de op.");
    const allowed: Record<string, string> = {
      filter: "column test value",
      sort: "column direction limit",
      distinct: "by",
      select: "columns",
      join: "by right rightBy kind",
      group: "by metrics",
      pivot: "by axis metric",
      totals: "metrics",
      share: "column base by as",
      period: "column unit as",
      diff: "column base by as",
      variation: "column base by as",
    };
    if (Object.hasOwn(allowed, s.op)) {
      const keys = allowed[s.op]!.split(" ");
      check(
        Object.keys(s).every((k) => k === "op" || keys.includes(k)),
        "Campos não aceitos: " +
          Object.keys(s)
            .filter((k) => k !== "op" && !keys.includes(k))
            .join(", ") +
          ". Passo " +
          (i + 1) +
          " (" +
          s.op +
          ") aceita apenas " +
          keys.join(", ") +
          ". Separe operações em passos.",
      );
    }
    const { op } = s;
    const c = "column" in s ? s.column : "";
    if (
      names.includes("parcela") &&
      (["group", "pivot", "totals"].includes(op) ||
        (op === "select" && !s.columns?.includes("parcela")) ||
        (op === "distinct" && !s.by?.includes("parcela")))
    )
      included = installments(rows);
    if (op === "filter") {
      const { value, test } = s;
      if (
        (c === "dia_semana" || c === "dia_da_semana_do_registro") &&
        !names.includes(c) &&
        names.includes("dias_da_turma")
      )
        throw Error(
          "Use dias_da_turma para o dia de aula. Para o dia do registro, use period sobre data com unit weekday.",
        );
      columns([c]);
      check(
        ["eq", "ne", "in", "contains", "gt", "gte", "lt", "lte"].includes(test) &&
          value !== undefined,
        "Escolha test e value para o filtro.",
      );
      if (test === "in") check(Array.isArray(value), "in exige lista.");
      const sample = rows.find((row) => row[c] != null)?.[c];
      if (sample != null) {
        if (test === "contains")
          check(
            typeof sample === "string" && typeof value === "string",
            "Use contains somente com textos.",
          );
        for (const v of test === "in" ? (value as Cell[]) : [value])
          check(
            v === null || typeof v === typeof sample,
            "Compare valores do mesmo tipo da coluna (" + typeof sample + ").",
          );
      }
      rows = rows.filter((r) => {
        const v = r[c] ?? null;
        if (c === "dias_da_turma" && typeof v === "string" && ["in", "eq", "ne"].includes(test)) {
          const normalize = (x: string) =>
            x
              .normalize("NFD")
              .replace(/\p{M}/gu, "")
              .toLowerCase()
              .trim()
              .replace(/[- ]feira$/, "");
          const days = v.split(",").map(normalize);
          const match = (test === "in" ? (value as Cell[]) : [value]).some(
            (d: unknown) => typeof d === "string" && (v === d || days.includes(normalize(d))),
          );
          return test === "ne" ? !match : match;
        }
        if (test === "in") return (value as Cell[]).includes(v);
        if (test === "contains") return typeof v === "string" && v.includes(value as string);
        if (test === "eq") return v === value;
        if (test === "ne") return v !== value;
        if (v === null || value === null) return false;
        check(typeof v === typeof value, "Compare valores do mesmo tipo.");
        const d = compare(v, value as Cell);
        return test === "gt" ? d > 0 : test === "gte" ? d >= 0 : test === "lt" ? d < 0 : d <= 0;
      });
    } else if (op === "sort") {
      columns([c]);
      check(["asc", "desc"].includes(s.direction ?? "asc"), "Use asc ou desc.");
      rows.sort((a, b) => (s.direction === "desc" ? -1 : 1) * compare(a[c] ?? null, b[c] ?? null));
      if (s.limit !== undefined) {
        check(Number.isInteger(s.limit) && s.limit > 0, "Use limite inteiro positivo.");
        rows = rows.slice(0, s.limit);
      }
    } else if (op === "select" || op === "distinct") {
      names = columns(op === "select" ? s.columns : s.by);
      check(names.length, "Escolha ao menos uma coluna.");
      if (op === "distinct") rows = grouped(rows, names).map((g) => g[0]!);
      rows = rows.map((r) => lineage.copy(r, pick(r, names)));
    } else if (op === "join") {
      const right = source(s.right),
        by = columns(s.by),
        other = right.columns.map((c) => c.name),
        on = columns(s.rightBy ?? by, other);
      check(
        by.length && by.length === on.length && ["inner", "left"].includes(s.kind ?? "inner"),
        "Informe chaves correspondentes e kind inner ou left.",
      );
      const extras = other
        .filter((n) => !on.includes(n))
        .map((n) => [n, names.includes(n) ? right.name + "_" + n : n] as const);
      const lookup = new Map<string, Row[]>();
      for (const row of right.rows) {
        if (on.some((n) => row[n] == null)) continue;
        const k = key(row, on);
        if (!lookup.has(k)) lookup.set(k, []);
        lookup.get(k)!.push(row);
      }
      const trace = lineage.join(extras);
      const joined: Row[] = [];
      for (const row of rows) {
        const matches = lookup.get(key(row, by)) ?? (s.kind === "left" ? [{} as Row] : []);
        check(joined.length + matches.length <= 30000, "Junção grande. Agrupe antes pelas chaves.");
        for (const match of matches)
          joined.push(
            trace(row, match, {
              ...row,
              ...Object.fromEntries(extras.map(([n, out]) => [out, match[n] ?? null])),
            }),
          );
      }
      rows = joined;
      const rightUnits = units(right.columns);
      for (const [name, out] of extras) known.set(out, rightUnits.get(name));
      names = names.concat(extras.map((pair) => pair[1]));
    } else if (op === "totals" || op === "group") {
      const totals = op === "totals";
      check(!totals || i === 0, "Use totals no primeiro passo com as fontes originais.");
      const by = totals ? [] : columns(s.by ?? []);
      check(
        s.metrics && typeof s.metrics === "object" && Object.keys(s.metrics).length,
        "Informe metrics com nomes de saída.",
      );
      const metrics = Object.entries(s.metrics).map(([name, spec]) => {
        check(safe(name) && typeof spec === "string", "Use nome simples e métrica textual.");
        if (!totals) {
          lineage.check(rows, spec);
          return [name, metric(spec, names)] as const;
        }
        const [id, ...parts] = spec.split(":");
        const t = source(id!);
        const fn = metric(
          parts.join(":"),
          t.columns.map((c) => c.name),
        );
        return [name, () => fn(t.rows)] as const;
      });
      lineage = new Lineage();
      groupKeys = by;
      grand = by.length
        ? Object.fromEntries(metrics.map(([name, fn]) => [name, fn(rows)]))
        : undefined;
      rows = grouped(rows, by).map((g) => ({
        ...pick(g[0] ?? {}, by),
        ...Object.fromEntries(metrics.map(([name, fn]) => [name, fn(g)])),
      }));
      const next = Object.entries(s.metrics).map(([name, spec]) => {
        const [id, ...parts] = (spec as string).split(":");
        return [
          name,
          totals
            ? metricUnit(parts.join(":"), units(source(id!).columns))
            : metricUnit(spec as string, known),
        ] as const;
      });
      for (const [name, unit] of next) known.set(name, unit);
      names = by.concat(metrics.map((m) => m[0]));
    } else if (op === "pivot") {
      const by = columns(s.by ?? []);
      columns([...by, s.axis]);
      check(by.length <= 3, "Use até três eixos de linha e um de coluna.");
      const fn = metric(s.metric, names);
      lineage.check(rows, s.metric);
      lineage = new Lineage();
      const labels = [...new Set(rows.map((r) => r[s.axis] ?? null))];
      check(
        labels.length && labels.length <= 128,
        "Restrinja os valores do eixo de coluna a 1–128.",
      );
      const aliases = labels.map((_, j) => "p" + j);
      rows = grouped(rows, by).map((g) => ({
        ...pick(g[0] ?? {}, by),
        ...Object.fromEntries(
          labels.map((label, j) => [
            aliases[j],
            fn(g.filter((r) => (r[s.axis] ?? null) === label)),
          ]),
        ),
      }));
      for (const alias of aliases) known.set(alias, metricUnit(s.metric, known));
      names = by.concat(aliases);
      // Return labels separately so that pivot columns are reusable as identifiers.
      for (let j = 0; j < labels.length; j++) descriptions.set(aliases[j]!, String(labels[j]));
    } else if (op === "period") {
      columns([c]);
      const out = s.as ?? s.unit;
      check(
        ["month", "weekday"].includes(s.unit) && safe(out) && !names.includes(out),
        "Use month ou weekday e nome novo em as.",
      );
      rows = rows.map((row) => {
        const v = row[c];
        if (v == null) return lineage.copy(row, { ...row, [out]: null });
        check(typeof v === "string" && /^\d{4}-\d{2}-\d{2}/u.test(v), "Use uma data ISO.");
        const date = v.slice(0, 10);
        const day = new Date(date);
        check(
          Number.isFinite(day.getTime()) && day.toISOString().startsWith(date),
          "Data inválida. Use uma data ISO.",
        );
        return lineage.copy(row, {
          ...row,
          [out]:
            s.unit === "month"
              ? date.slice(0, 7)
              : ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][
                  day.getUTCDay()
                ]!,
        });
      });
      names = [...names, out];
    } else if (["share", "diff", "variation"].includes(op)) {
      columns([c]);
      const out = s.as ?? op;
      check(safe(out) && !names.includes(out), "Escolha as com nome novo.");
      if ((op !== "share" || s.base !== undefined) && s.base !== "@prev") columns([s.base!]);
      const by = columns(s.by ?? []);
      if (
        s.base &&
        s.base !== "@prev" &&
        known.get(c) &&
        known.get(s.base) &&
        known.get(c) !== known.get(s.base)
      )
        throw Error("Compare medidas da mesma unidade.");
      known.set(out, op === "diff" ? known.get(c) : "%");
      const computed = new Map<Row, Cell>();
      for (const group of grouped(rows, by)) {
        const total =
          op === "share" && s.base === undefined ? metric("sum:" + c, names)(group) : null;
        for (const [j, r] of group.entries()) {
          const base =
            op === "share" && s.base === undefined
              ? total
              : s.base === "@prev"
                ? group[j - 1]?.[c]
                : r[s.base!];
          computed.set(
            r,
            base == null || r[c] == null || (op !== "diff" && base === 0)
              ? null
              : round(
                  op === "diff"
                    ? num(r[c]) - num(base)
                    : (100 * (num(r[c]) - (op === "share" ? 0 : num(base)))) / num(base),
                ),
          );
        }
      }
      rows = rows.map((r) => lineage.copy(r, { ...r, [out]: computed.get(r)! }));
      names = [...names, out];
    } else
      throw Error(
        "Operação desconhecida. Use filter, select, sort, join, period, group, distinct, totals, pivot, share, diff ou variation.",
      );
    check(
      names.length <= 256 && new Set(names).size === names.length,
      "Nomes de saída repetidos ou mais de 256 colunas. Renomeie as métricas.",
    );
  }
  return {
    rows,
    names,
    descriptions,
    known,
    grand,
    groupKeys,
    included: names.includes("parcela") ? installments(rows) : included,
  };
}
