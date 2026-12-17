import { CalculationError } from "../codes.js";
import type { JsonValue } from "../../catalog/definition.js";
import type { Result } from "../result.js";
const maxRows = 30_000;
const maxFields = 256;
const maxBytes = 12_000_000;
export function assertStepLimits(tables: Result[], steps: JsonValue | undefined): void {
  if (
    tables.some((table) => table.rows.length > maxRows || table.columns.length > maxFields) ||
    Buffer.byteLength(JSON.stringify(tables)) > maxBytes ||
    Buffer.byteLength(JSON.stringify(steps ?? null)) > maxBytes
  )
    throw new CalculationError(
      "calc_too_large",
      "A entrada ultrapassa o limite de cálculo. Reduza as linhas ou colunas.",
    );
}
