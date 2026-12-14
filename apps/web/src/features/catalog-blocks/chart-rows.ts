import type { Row, CellValue } from "./spec";

export const MAX_PANELS = 12;
export function categoryLabel(value: CellValue | undefined): string {
  return value === null || value === undefined ? "Sem valor" : String(value);
}
type Panel = {
  axis: string;
  series?: string | undefined;
  measure: string;
  categories: readonly CellValue[];
  groups: readonly CellValue[];
  facet?: string | undefined;
  panel?: CellValue | undefined;
};

function belongs(row: Row, panel: Panel): boolean {
  return panel.facet === undefined || (row[panel.facet] ?? null) === panel.panel;
}
function numeric(value: CellValue | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Keep typed keys until presentation. The caller supplies the complete domain
 * for all panels, including any unobserved periods that break a line. */
export function chartRows(rows: readonly Row[], panel: Panel): Row[] {
  const positions = new Map(panel.groups.map((label, index) => [label, index]));
  const points = new Map<CellValue, Record<string, CellValue>>();
  for (const label of panel.categories) points.set(label, { category: categoryLabel(label) });
  for (const row of rows) {
    if (!belongs(row, panel)) continue;
    const point = points.get(row[panel.axis] ?? null);
    const index = panel.series ? positions.get(row[panel.series] ?? null) : 0;
    if (!point || index === undefined) continue;
    point["v" + index] = numeric(row[panel.measure]);
  }
  return [...points.values()];
}
