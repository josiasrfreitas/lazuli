import { z } from "@lazuli/validators";

import type { CatalogItem, JsonValue } from "./definition.js";

/*
 * Every item takes the same input shape, generated from its declaration: period, groupBy,
 * filters, sort and limit. Items never write a schema by hand, so the zod schema that validates a
 * call and the JSON schema the model reads cannot drift apart.
 */

/** Rows sent to the interface when the call names no limit, and the most it may ask for. */
export const DEFAULT_ROW_LIMIT = 1000;
export const MAX_ROW_LIMIT = 5000;
const MAX_FILTER_LENGTH = 100;
const MAX_MONTH_SPAN = 36;
const MONTHS_IN_YEAR = 12;
const MONTH = /^20\d{2}-(0[1-9]|1[0-2])$/u;

export type SortDirection = "asc" | "desc";

export type CatalogInput = {
  period?: { from: string; to: string } | { semester: string } | undefined;
  groupBy?: string[] | undefined;
  filters?: Record<string, string | undefined> | undefined;
  sort?: { column: string; direction: SortDirection } | undefined;
  limit?: number | undefined;
};

type Schema = z.ZodType<CatalogInput, z.ZodTypeDef, JsonValue>;

function monthIndex(month: string): number {
  const [year, number] = month.split("-").map(Number) as [number, number];
  return year * MONTHS_IN_YEAR + number;
}

const monthRange = z
  .object({
    from: z.string().regex(MONTH, "use AAAA-MM"),
    to: z.string().regex(MONTH, "use AAAA-MM"),
  })
  .strict()
  .refine(({ from, to }) => from <= to, "o período começa depois de terminar")
  .refine(
    ({ from, to }) => monthIndex(to) - monthIndex(from) < MAX_MONTH_SPAN,
    `o período pode ter no máximo ${MAX_MONTH_SPAN} meses`,
  );
const semester = z.object({ semester: z.string().min(1).max(MAX_FILTER_LENGTH) }).strict();

function names(record: Readonly<Record<string, object>>): [string, ...string[]] {
  return Object.keys(record) as [string, ...string[]];
}

/** Every column the item can return: dimensions, measures and derived columns. */
export function columnNames(item: CatalogItem): string[] {
  return [
    ...Object.keys(item.dimensions),
    ...Object.keys(item.measures),
    ...Object.keys(item.derived ?? {}),
  ];
}

function filterSchema(item: CatalogItem): z.ZodTypeAny {
  const shape = Object.fromEntries(
    Object.entries(item.filters).map(([name, filter]) => [
      name,
      (filter.values === undefined
        ? z.string().trim().min(1).max(MAX_FILTER_LENGTH)
        : z.enum(filter.values)
      ).optional(),
    ]),
  );
  return z.object(shape).strict().optional();
}

const PERIOD_SCHEMAS = { months: monthRange, semester, none: undefined } as const;

/** The zod schema of an item's input, generated from its declaration. */
export function inputSchema(item: CatalogItem): Schema {
  const period = PERIOD_SCHEMAS[item.period];
  return z
    .object({
      ...(period === undefined ? {} : { period: period.optional() }),
      groupBy: z
        .array(z.enum(names(item.dimensions)))
        .min(item.groupBy.min)
        .max(item.groupBy.max)
        .refine((list) => new Set(list).size === list.length, "dimensão repetida")
        .optional(),
      filters: filterSchema(item),
      sort: z
        .object({
          column: z.enum(columnNames(item) as [string, ...string[]]),
          direction: z.enum(["asc", "desc"]).default("asc"),
        })
        .strict()
        .optional(),
      limit: z.number().int().min(1).max(MAX_ROW_LIMIT).optional(),
    })
    .strict() as never;
}

type JsonSchema = { [key: string]: JsonValue };

function filterJsonSchema(item: CatalogItem): JsonSchema {
  const properties: JsonSchema = {};
  for (const [name, filter] of Object.entries(item.filters))
    properties[name] =
      filter.values === undefined
        ? { type: "string", description: filter.label, maxLength: MAX_FILTER_LENGTH }
        : { type: "string", description: filter.label, enum: [...filter.values] };
  return { type: "object", properties, additionalProperties: false };
}

const PERIOD_JSON: Record<CatalogItem["period"], JsonSchema | undefined> = {
  months: {
    type: "object",
    description: `Meses AAAA-MM, no máximo ${MAX_MONTH_SPAN}; padrão: janeiro do ano corrente até o mês corrente`,
    properties: { from: { type: "string" }, to: { type: "string" } },
    required: ["from", "to"],
    additionalProperties: false,
  },
  semester: {
    type: "object",
    description: "Nome do semestre; padrão: o semestre corrente",
    properties: { semester: { type: "string" } },
    required: ["semester"],
    additionalProperties: false,
  },
  none: undefined,
};

/** The same input as a JSON schema, for the model and the web application. */
export function inputJsonSchema(item: CatalogItem): JsonSchema {
  const period = PERIOD_JSON[item.period];
  return {
    type: "object",
    additionalProperties: false,
    properties: {
      ...(period === undefined ? {} : { period }),
      groupBy: {
        type: "array",
        items: { type: "string", enum: Object.keys(item.dimensions) },
        minItems: item.groupBy.min,
        maxItems: item.groupBy.max,
        description: `padrão: ${item.groupBy.default.join(", ") || "uma linha por registro"}`,
      },
      filters: filterJsonSchema(item),
      sort: {
        type: "object",
        properties: {
          column: { type: "string", enum: columnNames(item) },
          direction: { type: "string", enum: ["asc", "desc"] },
        },
        required: ["column"],
        additionalProperties: false,
      },
      limit: { type: "integer", minimum: 1, maximum: MAX_ROW_LIMIT },
    },
  };
}

/** Zod issues as one sentence the model can act on. */
export function describeIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join(".") || "entrada"}: ${issue.message}`)
    .join("; ");
}
