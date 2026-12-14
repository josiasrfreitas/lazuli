import type { CatalogItem, CellValue, DerivedColumnDeclaration, Row } from "./definition.js";
import type { SortDirection } from "./input.js";
import type { ResultColumn } from "./shape.js";

/*
 * Turns what an item's `run` returned into the result's rows: keeps only the visible columns,
 * computes derived columns, sorts and limits. Pure, so every item behaves the same.
 */

const PERCENT = 100;
const HUNDREDTHS = 100;
const round = (value: number): number => Math.round(value * HUNDREDTHS) / HUNDREDTHS;

/**
 * The columns of a result: the grouped dimensions in the order asked (every dimension when not
 * grouped), then the measures, then the derived columns, minus those `visible` rejects. A derived
 * column is withheld when a column it reads is.
 */
export function resultColumns(
  item: CatalogItem,
  { groupBy, visible }: { groupBy: readonly string[]; visible: (name: string) => boolean },
): ResultColumn[] {
  const dimensions = groupBy.length > 0 ? groupBy : Object.keys(item.dimensions);
  const declared = [
    ...dimensions.map((name) => [name, item.dimensions[name]!] as const),
    ...Object.entries(item.measures),
  ]
    .filter(([name]) => visible(name))
    .map(([name, column]) => ({
      name,
      label: column.label,
      type: column.type,
      identifiesPerson: column.identifiesPerson === true,
      ...(column.type === "category" && column.source === "controlled"
        ? { controlled: true as const }
        : {}),
    }));
  const present = new Set(declared.map((column) => column.name));
  const derived = Object.entries(item.derived ?? {})
    .filter(
      ([name, column]) =>
        visible(name) && derivedSources(column).every((source) => present.has(source)),
    )
    .map(([name, column]) => ({
      name,
      label: column.label,
      type:
        column.derive.kind === "change"
          ? item.measures[column.derive.of]!.type
          : ("percent" as const),
      identifiesPerson: false,
    }));
  return [...declared, ...derived];
}

/** The measures a derived column reads. */
export function derivedSources(column: DerivedColumnDeclaration): string[] {
  const { derive } = column;
  return derive.kind === "ratio" ? [derive.numerator, derive.denominator] : [derive.of];
}

function numberAt(row: Row | undefined, name: string): number | null {
  const value = row?.[name];
  return typeof value === "number" ? value : null;
}

function deriveValue(
  column: DerivedColumnDeclaration,
  { rows, index, total }: { rows: readonly Row[]; index: number; total: number },
): CellValue {
  const { derive } = column;
  const row = rows[index];
  if (derive.kind === "ratio") {
    const numerator = numberAt(row, derive.numerator);
    const denominator = numberAt(row, derive.denominator);
    return numerator === null || !denominator ? null : round((PERCENT * numerator) / denominator);
  }
  const value = numberAt(row, derive.of);
  if (derive.kind === "share")
    return value === null || total === 0 ? null : round((PERCENT * value) / total);
  const previous = index === 0 ? null : numberAt(rows[index - 1], derive.of);
  return value === null || previous === null ? null : round(value - previous);
}

function columnTotal(rows: readonly Row[], name: string): number {
  return rows.reduce((sum, row) => sum + (numberAt(row, name) ?? 0), 0);
}

function compareValues(left: string | number, right: string | number): number {
  return typeof left === "number" && typeof right === "number"
    ? left - right
    : String(left).localeCompare(String(right), "pt-BR");
}

/** Rows projected onto `columns`, sorted, with derived columns computed after sorting. */
export function finishRows(
  item: CatalogItem,
  input: {
    rows: readonly Row[];
    columns: readonly ResultColumn[];
    sort: { column: string; direction: SortDirection } | undefined;
  },
): Row[] {
  const derivedNames = new Set(Object.keys(item.derived ?? {}));
  const stored = input.columns.filter((column) => !derivedNames.has(column.name));
  let rows: Row[] = input.rows.map((row) =>
    Object.fromEntries(stored.map((column) => [column.name, row[column.name] ?? null])),
  );
  const sort = input.sort;
  // A sort on a derived column is applied after deriving; any other sort before.
  if (sort !== undefined && !derivedNames.has(sort.column)) rows = sortRows(rows, sort);
  const derived = input.columns.filter((column) => derivedNames.has(column.name));
  const totals = new Map<string, number>();
  const all = rows;
  rows = all.map((row, index) => {
    const values = Object.fromEntries(
      derived.map((column) => {
        const declaration = item.derived![column.name]!;
        const source = derivedSources(declaration)[0]!;
        if (!totals.has(source)) totals.set(source, columnTotal(all, source));
        return [
          column.name,
          deriveValue(declaration, { rows: all, index, total: totals.get(source)! }),
        ];
      }),
    );
    return { ...row, ...values };
  });
  return sort !== undefined && derivedNames.has(sort.column) ? sortRows(rows, sort) : rows;
}

/** Sorted by one column; empty values always last. */
function sortRows(rows: Row[], sort: { column: string; direction: SortDirection }): Row[] {
  const sign = sort.direction === "desc" ? -1 : 1;
  return rows.toSorted((leftRow, rightRow) => {
    const left = leftRow[sort.column] ?? null;
    const right = rightRow[sort.column] ?? null;
    if (left === null || right === null) return Number(left === null) - Number(right === null);
    return sign * compareValues(left, right);
  });
}
