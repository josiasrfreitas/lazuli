import { z } from "@lazuli/validators";

import type { Row, JsonValue } from "../definition.js";
import type { ResultColumn } from "../shape.js";

/**
 * type selects the renderer. result is the query call id, title an optional heading.
 * where compares column with a question threshold (value) using op. All filters must match.
 * chart uses x as the category column. Each series draws column with mark (bar, line or area),
 * axis (left by default), optional display label and transform (raw, running total, share or
 * percentage change). splitBy creates one series per distinct value. layout groups or stacks.
 * stat displays aggregate of column under label. comparison describes a second stat the same way.
 * table shows columns in order, sorted by sortBy.column in direction, capped at limit rows.
 * text is the narrative. Data blocks refer to columns, never inline result values.
 */

/** Limits the validator enforces; exported so tests and the prompt quote the same numbers. */
export const BLOCK_LIMITS = {
  blocks: 6,
  filters: 3,
  title: 80,
  seriesLabel: 40,
  statLabel: 60,
  series: 4,
  /** Distinct x values a bar chart may draw. */
  barCategories: 24,
  /** Distinct x values a line or area chart may draw. */
  linePoints: 120,
  splitValues: 8,
  tableColumns: 8,
  tableRows: 1000,
  textLength: 600,
} as const;

const columnName = z.string().min(1);
const resultId = z.string().min(1);

const whereSchema = z
  .array(
    z.strictObject({
      column: columnName,
      op: z.enum(["=", "!=", "<", "<=", ">", ">="]),
      value: z.union([z.string(), z.number()]),
    }),
  )
  .max(BLOCK_LIMITS.filters)
  .optional()
  .describe("Filtros sobre as linhas; o valor vem da pergunta, nunca dos dados");

const aggregateSchema = z.enum([
  "sum",
  "mean",
  "min",
  "max",
  "count",
  "first",
  "last",
  "change_pct",
]);

const chartSchema = z.strictObject({
  type: z.literal("chart"),
  result: resultId,
  title: z.string().max(BLOCK_LIMITS.title).optional(),
  // oxlint-disable-next-line eslint-compat/id-length -- Public chart category key from the measured spec.
  x: columnName.describe("Coluna do eixo x (texto, mês ou data)"),
  series: z
    .array(
      z.strictObject({
        column: columnName.describe("Coluna numérica"),
        mark: z.enum(["bar", "line", "area"]),
        axis: z.enum(["left", "right"]).optional(),
        transform: z.enum(["none", "cumulative", "share", "change_pct"]).optional(),
        label: z.string().max(BLOCK_LIMITS.seriesLabel).optional(),
      }),
    )
    .min(1),
  splitBy: columnName.optional().describe("Coluna de texto que divide uma série em várias"),
  layout: z.enum(["grouped", "stacked"]).optional(),
  where: whereSchema,
});

const statSchema = z.strictObject({
  type: z.literal("stat"),
  result: resultId,
  label: z.string().max(BLOCK_LIMITS.statLabel),
  column: columnName,
  aggregate: aggregateSchema,
  where: whereSchema,
  comparison: z
    .strictObject({
      result: resultId,
      column: columnName,
      aggregate: aggregateSchema,
      label: z.string().max(BLOCK_LIMITS.statLabel),
      where: whereSchema,
    })
    .optional(),
});

const tableSchema = z.strictObject({
  type: z.literal("table"),
  result: resultId,
  title: z.string().max(BLOCK_LIMITS.title).optional(),
  columns: z.array(columnName).min(1),
  sortBy: z.strictObject({ column: columnName, direction: z.enum(["asc", "desc"]) }).optional(),
  limit: z.number().int().positive().optional().describe("Sem limite, a interface pagina"),
  where: whereSchema,
});

const textSchema = z.strictObject({ type: z.literal("text"), text: z.string() });

const blockSchema = z.discriminatedUnion("type", [
  chartSchema,
  statSchema,
  tableSchema,
  textSchema,
]);

const blocksSchema = z.array(blockSchema).min(1).max(BLOCK_LIMITS.blocks);
const specSchema = z.strictObject({ blocks: blocksSchema });

export type Spec = z.infer<typeof specSchema>;
export type Block = z.infer<typeof blockSchema>;
type Where = z.infer<typeof whereSchema>;

/** What the validator knows of a result: its columns and rows (use interface rows here). */
export type KnownResult = { columns: ResultColumn[]; rows: Row[] };

const NUMERIC_AGGREGATES_ONLY = new Set(["sum", "mean", "min", "max", "change_pct"]);

function numeric(column: ResultColumn): boolean {
  return ["money", "number", "percent"].includes(column.type);
}

type Validation =
  | { ok: true; spec: Spec }
  | {
      ok: false;
      error: { code: "invalid_block"; block: number } | { code: "invalid_spec"; block: null };
    };

/** Parse once. Expose only a one-based block position, never private row-dependent details. */
export function parseAnswer(raw: JsonValue, results: ReadonlyMap<string, KnownResult>): Validation {
  const parsed = specSchema.safeParse(raw);
  if (!parsed.success) {
    const index = parsed.error.issues[0]?.path[1];
    return typeof index === "number"
      ? { ok: false, error: { code: "invalid_block", block: index + 1 } }
      : { ok: false, error: { code: "invalid_spec", block: null } };
  }
  const invalid = validateBlocks(parsed.data.blocks, results);
  return invalid === undefined
    ? { ok: true, spec: parsed.data }
    : { ok: false, error: { code: "invalid_block", block: invalid } };
}

function validateBlocks(
  blocks: Block[],
  results: ReadonlyMap<string, KnownResult>,
): number | undefined {
  for (const [index, block] of blocks.entries()) if (!validBlock(block, results)) return index + 1;
  return undefined;
}

type Lookup = (name: string) => ResultColumn | undefined;
type Chart = z.infer<typeof chartSchema>;
type Source = { rows: Row[]; column: Lookup };

function validBlock(block: Block, results: ReadonlyMap<string, KnownResult>): boolean {
  if (block.type === "text") return block.text.length <= BLOCK_LIMITS.textLength;
  const result = results.get(block.result);
  if (!result) return false;
  const column: Lookup = (name) => result.columns.find((candidate) => candidate.name === name);
  if (!validWhere(block.where, column)) return false;
  if (block.type === "stat") {
    const found = column(block.column);
    if (!found || (NUMERIC_AGGREGATES_ONLY.has(block.aggregate) && !numeric(found))) return false;
    return !block.comparison || validBlock({ type: "stat", ...block.comparison }, results);
  }
  const source = { column, rows: filterRows(result.rows, block.where) };
  return block.type === "table" ? validTable(block, source) : validChart(block, source);
}

function validTable(block: z.infer<typeof tableSchema>, { column, rows }: Source): boolean {
  if (block.columns.length > BLOCK_LIMITS.tableColumns) return false;
  if (block.sortBy && !column(block.sortBy.column)) return false;
  return (
    (block.limit ?? rows.length) <= BLOCK_LIMITS.tableRows &&
    block.columns.every((name) => column(name) !== undefined)
  );
}

function validWhere(where: Where, column: Lookup): boolean {
  for (const condition of where ?? []) {
    const found = column(condition.column);
    if (!found || numeric(found) !== (typeof condition.value === "number")) return false;
    const ordered = ["<", "<=", ">", ">="].includes(condition.op);
    if (ordered && !numeric(found) && found.type !== "date") return false;
  }
  return true;
}

function validSeries(block: Chart, column: Lookup): boolean {
  if (block.series.length > BLOCK_LIMITS.series) return false;
  for (const series of block.series) {
    const found = column(series.column);
    if (!found || !numeric(found)) return false;
  }
  if (block.series.every((series) => series.axis === "right")) return false;
  if (block.layout !== "stacked") return true;
  const marks = new Set(block.series.map((series) => series.mark));
  return !marks.has("line") && marks.size === 1;
}

function validSplit(block: Chart, { rows, column }: Source): boolean {
  const { splitBy } = block;
  if (splitBy === undefined) return true;
  const split = column(splitBy);
  if (!split || numeric(split) || block.series.length > 1) return false;
  const splitValues = new Set(rows.map((row) => row[splitBy])).size;
  if (splitValues > BLOCK_LIMITS.splitValues) return false;
  return true;
}

function validChart(block: Chart, source: Source): boolean {
  const { rows, column } = source;
  const category = column(block.x);
  if (!category || numeric(category) || rows.length === 0) return false;
  if (!validSeries(block, column) || !validSplit(block, source)) return false;
  const categories = new Set(rows.map((row) => row[block.x]));
  const hasBars = block.series.some((series) => series.mark === "bar");
  const limit = hasBars ? BLOCK_LIMITS.barCategories : BLOCK_LIMITS.linePoints;
  if (categories.size > limit) return false;
  const keyed = new Set(
    rows.map((row) =>
      JSON.stringify([row[block.x], block.splitBy === undefined ? null : row[block.splitBy]]),
    ),
  );
  return keyed.size === rows.length;
}

/** Applies a block's `where` to the rows, as the interface would. */
export function filterRows(rows: Row[], where: Where): Row[] {
  if (where === undefined || where.length === 0) return rows;
  return rows.filter((row) =>
    where.every(({ column, op, value }) => {
      const cell = row[column];
      if (cell === null || cell === undefined) return false;
      switch (op) {
        case "=": {
          return cell === value;
        }
        case "!=": {
          return cell !== value;
        }
        case "<": {
          return cell < value;
        }
        case "<=": {
          return cell <= value;
        }
        case ">": {
          return cell > value;
        }
        case ">=": {
          return cell >= value;
        }
      }
    }),
  );
}
