import type { Row } from "../result.js";
import { contributing } from "./lineage.js";
export function installments(rows: Row[]): string[] {
  return [...new Set(rows.flatMap((row) => contributing(row) ?? []))];
}
export function tracksInstallments(rows: Row[]): boolean {
  return rows.some((row) => contributing(row) !== undefined);
}
