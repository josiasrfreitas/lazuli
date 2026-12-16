import type { SqlRequest } from "./contract.js";
import { Workspace } from "./workspace.js";
import { maskLiterals } from "./sql-text.js";
import type { Result } from "../result.js";
import { duplicated } from "./lineage.js";
function sourceAliases(skeleton: string, tables: Result[]): Map<string, Result> {
  const aliases = new Map<string, Result>();
  for (const [, id, alias] of skeleton.matchAll(
    /\b(?:from|join)\s+(r\d+)(?:\s+(?:as\s+)?(?!where\b|join\b|inner\b|left\b|right\b|on\b|using\b|cross\b|outer\b)(\w+))?/gi,
  )) {
    const table = tables.find((table) => table.name === id!.toLowerCase());
    if (table) aliases.set((alias ?? id)!.toLowerCase(), table);
  }
  return aliases;
}
function aggregateMeasures(projection: string, aliases: Map<string, Result>): Set<string> {
  const measures = new Set<string>();
  for (const [, qualifier, col] of projection
    .toLowerCase()
    .matchAll(/\b(?:sum|count)\s*\(\s*(?:(\w+)\.)?(\w+)\s*\)/g)) {
    const sources = [...aliases].filter(
      ([alias, table]) =>
        (!qualifier || qualifier === alias) && table.columns.some((column) => column.name === col),
    );
    if (sources.length === 1) measures.add(sources[0]![0] + "." + col);
  }
  return measures;
}
// For simple SELECTs check the actual filtered join in the same isolated engine.
export async function checkJoin({ sql, tables, signal }: SqlRequest): Promise<void> {
  const skeleton = maskLiterals(sql);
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
  const measures = aggregateMeasures(skeleton.slice(0, start), sourceAliases(skeleton, tables));
  if (
    measures.size === 0 ||
    tables.some((table) => table.columns.some((column) => column.name === "ordem_interna"))
  )
    return;

  await verify({ tables, signal, sql }, { measures, relation });
}
async function verify(
  { tables, signal }: SqlRequest,
  { measures, relation }: { measures: Set<string>; relation: string },
): Promise<void> {
  const indexed = tables.map((table) => ({
    name: table.name,
    columns: [...table.columns, { name: "ordem_interna", type: "number" as const }],
    rows: table.rows.map((record, index) => ({ ...record, ordem_interna: index })),
  }));
  const checks = [...measures].map(
    (field, index) =>
      "count(" +
      field +
      ") - count(distinct case when " +
      field +
      " is not null then " +
      field.split(".")[0] +
      ".ordem_interna end) as repetidas" +
      index,
  );
  const result = await new Workspace(indexed, signal).query(
    "select " + checks.join(",") + " " + relation,
  );
  if (result.status === "ok")
    for (const [index, field] of [...measures].entries())
      if (Number(result.rows[0]?.["repetidas" + index]) > 0) duplicated(field);
}
