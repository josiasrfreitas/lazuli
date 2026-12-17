import type { VisibleSource } from "./session.js";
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

export function displayedValue(field: { source: string; column: string }, value: string): string {
  const source = sources.find((item) => item.key === field.source);
  const labels = source?.columns[field.column]?.valueLabels;
  return labels && Object.hasOwn(labels, value) ? (labels[value] ?? value) : value;
}
