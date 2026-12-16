import type { Row, Result } from "../chat/contract.js";
import { Workspace } from "./workspace.js";
function duplicated(column: string): never {
  throw Error(
    "A junção repetiu linhas de " +
      column +
      ". Agregue a outra tabela pela chave antes de juntar ou elimine duplicatas pela referência original antes de somar ou contar.",
  );
}

// Retain row identity, not the numeric value. Equal values may belong to distinct records.
export class Lineage {
  private origins = new WeakMap<Row, Row[]>();
  private columns = new Map<string, number>();
  private depth = 0;
  copy(row: Row, out: Row) {
    const refs = this.origins.get(row);
    if (refs) this.origins.set(out, refs);
    return out;
  }
  join(extras: readonly (readonly [string, string])[]) {
    const depth = ++this.depth;
    for (const [, column] of extras) this.columns.set(column, depth);
    return (row: Row, right: Row, out: Row) => {
      this.origins.set(out, [...(this.origins.get(row) ?? [row]), right]);
      return out;
    };
  }
  check(rows: Row[], spec: string) {
    const [op, column] = spec.split(":");
    if (!this.depth || !column || !["count", "sum"].includes(op!)) return;
    const pos = this.columns.get(column) ?? 0;
    const seen = new Set<Row>();
    for (const row of rows) {
      if (row[column] == null) continue;
      const origin = this.origins.get(row)?.[pos];
      if (!origin) continue;
      if (seen.has(origin)) duplicated(column);
      seen.add(origin);
    }
  }
}

// For simple SELECTs check the actual filtered join in the same isolated engine.
export async function checkJoin(sql: string, tables: Result[]) {
  const skeleton = sql.replace(/'(?:''|[^'])*'/g, (s) => " ".repeat(s.length));
  if (
    !/^[\s]*select\b/i.test(skeleton) ||
    !/\bjoin\b/i.test(skeleton) ||
    /\b(union|except|intersect|over|having)\b/i.test(skeleton) ||
    (skeleton.match(/\bselect\b/gi) ?? []).length !== 1
  )
    return;
  const start = skeleton.search(/\bfrom\b/i);
  if (start < 0) return;
  const end = skeleton.search(/\b(group\s+by|order\s+by|limit)\b/i);
  const relation = sql
    .slice(start, end < 0 ? undefined : end)
    .trim()
    .replace(/;$/, "");
  const aliases = new Map<string, Result>();
  for (const [, id, alias] of skeleton.matchAll(
    /\b(?:from|join)\s+(r\d+)(?:\s+(?:as\s+)?(?!where\b|join\b|inner\b|left\b|right\b|on\b|using\b|cross\b|outer\b)(\w+))?/gi,
  )) {
    const t = tables.find((t) => t.name === id!.toLowerCase());
    if (t) aliases.set((alias ?? id)!.toLowerCase(), t);
  }
  const measures = new Set<string>();
  for (const [, qualifier, col] of skeleton
    .slice(0, start)
    .toLowerCase()
    .matchAll(/\b(?:sum|count)\s*\(\s*(?:(\w+)\.)?(\w+)\s*\)/g)) {
    const sources = [...aliases].filter(
      ([alias, t]) => (!qualifier || qualifier === alias) && t.columns.some((c) => c.name === col),
    );
    if (sources.length === 1) measures.add(sources[0]![0] + "." + col);
  }
  if (!measures.size || tables.some((t) => t.columns.some((c) => c.name === "ordem_interna")))
    return;
  const indexed = tables.map((t) => ({
    name: t.name,
    columns: [...t.columns, { name: "ordem_interna", type: "number" as const }],
    rows: t.rows.map((r, i) => ({ ...r, ordem_interna: i })),
  }));
  const checks = [...measures].map(
    (field, i) =>
      "count(" +
      field +
      ") - count(distinct case when " +
      field +
      " is not null then " +
      field.split(".")[0] +
      ".ordem_interna end) as repetidas" +
      i,
  );
  const result = await new Workspace(indexed, "multiplicidade").query(
    "select " + checks.join(",") + " " + relation,
    "multiplicidade",
  );
  if (result.status === "ok")
    for (const [i, field] of [...measures].entries())
      if (Number(result.rows[0]?.["repetidas" + i]) > 0) duplicated(field);
}
