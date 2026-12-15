import { z } from "@lazuli/validators";
import type { JsonValue } from "./definition.js";

const MAX_LABEL_LENGTH = 200;
const MAX_KEY_LENGTH = 100;
const MAX_SERIES = 100;
const MAX_TOP_PAYERS = 5;
const label = z.string().trim().min(1).max(MAX_LABEL_LENGTH);
const series = z
  .object({
    column: label,
    kind: z.enum(["bar", "line", "area"]),
    stack: label.optional(),
  })
  .strict();
export const catalogExportSchema = z
  .object({
    key: label.max(MAX_KEY_LENGTH),
    // authorize parses the item-specific schema before persistence and again at generation.
    input: z.custom<JsonValue>(() => true).optional(),
    topPayers: z.number().int().min(1).max(MAX_TOP_PAYERS).optional(),
    title: label,
    chart: z
      .object({
        category: label,
        series: z.array(series).min(1).max(MAX_SERIES),
        valueAxisLabel: label.optional(),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type CatalogExportRequest = z.infer<typeof catalogExportSchema>;
