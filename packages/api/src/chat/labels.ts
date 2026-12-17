import type { Evidence, Reading } from "./evidence.js";
import { label } from "../catalog/neutral.js";
export function localEvidence({ evidence, result }: Reading): Evidence {
  if (!evidence.axes.some((axis) => label(axis.name))) return evidence;
  const rows = evidence.rows.map((row, index) => {
    const local = result.rows[index];
    if (!local || evidence.fields.some((field) => row[field.name] !== local[field.name]))
      return row;
    return Object.fromEntries(
      Object.entries(row).map(([key, value]) => [key, label(key) ? (local[key] ?? value) : value]),
    );
  });
  return { ...evidence, rows };
}
