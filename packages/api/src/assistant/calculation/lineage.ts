import type { Row } from "../result.js";
export function duplicated(column: string): never {
  throw new Error(
    "A junção repetiu linhas de " +
      column +
      ". Agregue a outra tabela pela chave antes de juntar ou elimine duplicatas pela referência original antes de somar ou contar.",
  );
}

// Live conversation results keep their row objects. Store only opaque identities
// and installment references outside the enumerable model payload.
type Trace = {
  root: symbol;
  columns: ReadonlyMap<string, symbol>;
  joined: boolean;
  lost?: true;
  installments: string[] | undefined;
};
const traces = new WeakMap<Row, Trace>();
const originalColumns = new Map<string, symbol>();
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
export function origin(row: Row, column?: string): symbol {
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
  { first, fields, joined: fromJoin }: { first: Row; fields: Map<string, symbol>; joined: boolean },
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
    const identity = origin(row, column);
    if (seen.has(identity)) duplicated(column ?? "origem");
    seen.add(identity);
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
    throw new Error(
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
