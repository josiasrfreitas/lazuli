import { CalculationError } from "../codes.js";
import type { Row } from "../result.js";
export function duplicated(column: string): never {
  throw new CalculationError(
    "calc_join_repeats_rows",
    "A junção repetiu linhas de " +
      column +
      ". Agregue a outra tabela pela chave antes de juntar ou elimine duplicatas pela referência original antes de somar ou contar.",
  );
}

// Live conversation results keep their row objects. Store only opaque identities
// and installment references outside the enumerable model payload.
export type Origin = symbol | readonly symbol[];
type Trace = {
  root: symbol;
  columns: ReadonlyMap<string, Origin>;
  joined: boolean;
  lost?: true;
  installments: string[] | undefined;
};
const traces = new WeakMap<Row, Trace>();
const originalColumns = new Map<string, Origin>();
function trace(row: Row): Trace {
  const previous = traces.get(row);
  if (previous) return previous;
  const initial = {
    root: Symbol(),
    columns: originalColumns,
    joined: false,
    installments: typeof row.parcela === "string" ? [row.parcela] : undefined,
  };
  traces.set(row, initial);
  return initial;
}
export function origin(row: Row, column?: string): Origin {
  const source = trace(row);
  return column ? (source.columns.get(column) ?? source.root) : source.root;
}
export function joined(row: Row): boolean {
  return traces.get(row)?.joined === true;
}
export function contributing(row: Row): string[] | undefined {
  return trace(row).installments;
}
export function copy(row: Row, out: Row): Row {
  traces.set(out, trace(row));
  return out;
}
export function projectOrigins(
  out: Row,
  { first, fields, joined: fromJoin }: { first: Row; fields: Map<string, Origin>; joined: boolean },
): Row {
  const original = trace(first);
  traces.set(out, { ...original, columns: fields, joined: fromJoin || original.joined });
  return out;
}
export function joinOrigins(extras: readonly (readonly [string, string])[]) {
  return ([row, right]: [Row, Row], out: Row): Row => {
    const columns = new Map(trace(row).columns);
    for (const [field, name] of extras) columns.set(name, origin(right, field));
    const combined = projectOrigins(out, { first: row, fields: columns, joined: true });
    if (trace(right).lost) trace(combined).lost = true;
    if (typeof out.parcela === "string") trace(combined).installments = [out.parcela];
    return combined;
  };
}
export function rowCountLabel(name: string): boolean {
  return /^(?:linhas(?:_da)?_juncao|joined_rows)$/iu.test(name);
}
export function checkMeasure(rows: Row[], { spec, name }: { spec: string; name: string }): void {
  const [op, column] = spec.split(":");
  if (!["count", "sum", "avg"].includes(op!)) return;
  requireOrigins(rows);
  if (!column && rowCountLabel(name)) return;
  const seen = new Set<symbol>();
  for (const row of rows) {
    if (!joined(row)) continue;
    if (missingValue(row, column)) continue;
    checkIdentity(seen, { identity: origin(row, column), column: column ?? "origem" });
  }
}
function missingValue(row: Row, column?: string): boolean {
  return !!column && (row[column] ?? null) === null;
}

// A copied or deserialized join cannot recover its per-column identities.
export function retainJoinMarker(rows: Row[]): void {
  for (const row of rows) {
    if (!joined(row)) traces.set(row, { ...trace(row), joined: true, lost: true });
  }
}
export function requireOrigins(rows: Row[]): void {
  if (missingOrigins(rows))
    throw new CalculationError(
      "calc_join_lost_rows",
      "A identidade das linhas da junção foi perdida. Refaça a junção com os resultados originais antes de somar, calcular a média ou contar.",
    );
}
export function missingOrigins(rows: Row[]): boolean {
  return rows.some((row) => traces.get(row)?.lost === true);
}
export function distinctRow(rows: Row[]): Row {
  const first = rows[0]!;
  const references = rows.flatMap((row) => contributing(row) ?? []);
  if (references.length === 0) return first;
  const out = { ...first };
  traces.set(out, { ...trace(first), installments: [...new Set(references)] });
  return out;
}

export function checkIdentity(
  seen: Set<symbol>,
  { identity, column }: { identity: Origin; column: string },
): void {
  for (const item of typeof identity === "symbol" ? [identity] : identity) {
    if (seen.has(item)) duplicated(column);
    seen.add(item);
  }
}
export function derive(
  row: Row,
  {
    output,
    value,
    inputs,
    previous,
  }: { output: string; value: Row[string]; inputs: string[]; previous?: Row | undefined },
): Row {
  const out: Row = { ...row, [output]: value };
  const first = trace(row);
  const fields = new Map(first.columns);
  const sources = previous ? [row, previous] : [row];
  fields.set(output, [
    ...new Set(sources.flatMap((source) => inputs.flatMap((field) => origin(source, field)))),
  ]);
  return projectOrigins(out, { first: row, fields, joined: first.joined });
}
