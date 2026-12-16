import type { Row } from "../result.js";
export function duplicated(column: string): never {
  throw new Error(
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
  copy(row: Row, out: Row): Row {
    const refs = this.origins.get(row);
    if (refs) this.origins.set(out, refs);
    return out;
  }
  join(extras: readonly (readonly [string, string])[]) {
    const depth = ++this.depth;
    for (const [, column] of extras) this.columns.set(column, depth);
    return ([row, right]: [Row, Row], out: Row) => {
      this.origins.set(out, [...(this.origins.get(row) ?? [row]), right]);
      return out;
    };
  }
  private isMeasure(op: string): boolean {
    return this.depth > 0 && ["count", "sum"].includes(op);
  }
  check(rows: Row[], spec: string): void {
    const [op, column] = spec.split(":");
    if (!column || !this.isMeasure(op!)) return;
    const pos = this.columns.get(column) ?? 0;
    const seen = new Set<Row>();
    for (const row of rows) {
      if ((row[column] ?? null) === null) continue;
      const origin = this.origins.get(row)?.[pos];
      if (!origin) continue;
      if (seen.has(origin)) duplicated(column);
      seen.add(origin);
    }
  }
}
