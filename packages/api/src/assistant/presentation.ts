import type { Column, Result } from "./result.js";
import type { VisibleSource } from "./session.js";
import { weekdayNames } from "./sources/contract.js";
import { sources } from "./sources/index.js";

type DisplayColumn = { label: string; values?: Readonly<Record<string, string>> };
export type SourceLabels = { subject: string; columns: Record<string, DisplayColumn> };

/** Server projection for the screen. Keep separate from catalog() and model results. */
export function sourceLabels(catalog: readonly VisibleSource[]): Record<string, SourceLabels> {
  const labels: Record<string, SourceLabels> = {};
  for (const visible of catalog) {
    const source = sources.find((item) => item.key === visible.key);
    if (!source) continue;
    const columns: Record<string, DisplayColumn> = {};
    for (const { name } of visible.columns) {
      const column = source.columns[name];
      if (!column) continue;
      columns[name] = {
        label: column.label,
        ...(column.valueLabels ? { values: { ...column.valueLabels } } : {}),
      };
    }
    labels[source.key] = { subject: source.subject, columns };
  }
  return labels;
}

/** A result column as the screen reads it. These words never reach the model. */
export type ShownColumn = Column & { label?: string; values?: Readonly<Record<string, string>> };

/** A join keeps the result's id in front of a repeated name (`r2_situacao`). */
const joined = /^(r\d+)_(.+)$/u;

/** The lists behind a result, the one a joined column came from first. */
function contributors(
  { name, coverage }: Result,
  { labels, from }: { labels: Record<string, SourceLabels>; from: string | undefined },
): SourceLabels[] {
  const reads = coverage ?? [{ id: "", name }];
  return [...reads.filter((read) => read.id === from), ...reads.filter((read) => read.id !== from)]
    .map((read) => labels[read.name])
    .filter((source) => source !== undefined);
}

/** Codes a calculation may carry under a name of its own; the first list to name one wins. */
function carriedValues(sources: readonly SourceLabels[]): Record<string, string> {
  const values: Record<string, string> = { ...weekdayNames };
  for (const source of sources.toReversed())
    for (const column of Object.values(source.columns)) Object.assign(values, column.values);
  return values;
}

/**
 * Names a column by the list it came from, read directly or through a calculation. A column the
 * calculation created has no label; the screen reads its name.
 */
export function shownColumn(
  column: Column,
  { result, labels }: { result: Result; labels: Record<string, SourceLabels> },
): ShownColumn {
  const [, from, base = column.name] = joined.exec(column.name) ?? [];
  const sources = contributors(result, { labels, from });
  const known = sources.find((source) => Object.hasOwn(source.columns, base))?.columns[base];
  if (known) return { ...column, ...known };
  const values = carriedValues(sources);
  // A pivot names its columns by position and describes each one with the value it stands for.
  if (column.description !== undefined)
    return { ...column, label: wordFor(column.description, values) };
  return column.type === "text" ? { ...column, values } : column;
}

/** The words the person reads for a stored code; anything else stays as it is. */
export function wordFor(value: string, values: ShownColumn["values"]): string {
  return values && Object.hasOwn(values, value) ? (values[value] ?? value) : value;
}

/** Translate before revealing aliases so a person's name is never edited as a code. */
export function answerText(labels: Record<string, SourceLabels>): (text: string) => string {
  const columns = new Set<string>();
  const words = new Map<string, string | null>();
  function register(code: string, label: string): void {
    words.set(code, words.has(code) && words.get(code) !== label ? null : label);
  }
  for (const source of Object.values(labels)) {
    for (const [name, column] of Object.entries(source.columns)) {
      columns.add(name);
      if (name.includes("_")) register(name, column.label);
      for (const [code, label] of Object.entries(column.values ?? {}))
        if (/^[A-Z][A-Z0-9_]*$/u.test(code)) register(code, label);
    }
  }
  return (text) =>
    text
      .replaceAll(/ ?\(\s*`?([a-z][a-z0-9_]*)\s*=[^()\n]+\)/gu, (annotation, name: string) =>
        columns.has(name) ? "" : annotation,
      )
      .replaceAll(/[\p{L}\p{M}\p{N}_]+/gu, (code) => words.get(code) ?? code);
}
