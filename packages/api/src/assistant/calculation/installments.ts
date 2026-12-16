import type { Row } from "../result.js";

export function installments(rows: Row[]): string[] {
  return [
    ...new Set(
      rows.flatMap((record) => (typeof record.parcela === "string" ? [record.parcela] : [])),
    ),
  ];
}
