import type { Row } from "../result.js";

export function installments(rows: Row[]) {
  return [...new Set(rows.flatMap((r) => (typeof r.parcela === "string" ? [r.parcela] : [])))];
}
