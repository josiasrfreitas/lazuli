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

export const blockSchema = z.discriminatedUnion("type", [
  chartSchema,
  statSchema,
  tableSchema,
  textSchema,
]);

const blocksSchema = z.array(blockSchema).min(1).max(BLOCK_LIMITS.blocks);
export const specSchema = z.strictObject({ blocks: blocksSchema });

export type Spec = z.infer<typeof specSchema>;
export type Block = z.infer<typeof blockSchema>;
type Where = z.infer<typeof whereSchema>;

/** What the validator knows of a result: its columns and rows (use interface rows here). */
export type KnownResult = { columns: ResultColumn[]; rows: Row[] };

const NUMERIC_AGGREGATES_ONLY = new Set(["sum", "mean", "min", "max", "change_pct"]);

function numeric(column: ResultColumn): boolean {
  return ["money", "number", "percent"].includes(column.type);
}

/** Validate untrusted blocks against successful calls only. Empty means drawable. */
export function validateBlocks(
  blocks: JsonValue,
  resultsById: ReadonlyMap<string, KnownResult>,
): string[] {
  const parsed = blocksSchema.safeParse(blocks);
  if (!parsed.success) return ["Formato ou quantidade de blocos inválida."];
  const errors: string[] = [];
  for (const [index, block] of parsed.data.entries()) {
    const at = `bloco ${index + 1} (${block.type})`;
    for (const message of validateBlock(block, resultsById)) errors.push(`${at}: ${message}`);
  }
  return errors;
}

function validateBlock(block: Block, results: ReadonlyMap<string, KnownResult>): string[] {
  if (block.type === "text")
    return block.text.length > BLOCK_LIMITS.textLength
      ? [`texto com mais de ${BLOCK_LIMITS.textLength} caracteres.`]
      : [];
  const result = results.get(block.result);
  if (result === undefined)
    return [
      `resultado "${block.result}" não existe; ids disponíveis: ${[...results.keys()].join(", ") || "nenhum"}.`,
    ];
  const errors: string[] = [];
  const column = (name: string): ResultColumn | undefined => {
    const found = result.columns.find((candidate) => candidate.name === name);
    if (found === undefined)
      errors.push(
        `coluna "${name}" não existe em ${block.result}; colunas: ${result.columns.map((entry) => entry.name).join(", ")}.`,
      );
    return found;
  };
  errors.push(...validateWhere(block.where, column));
  const rows = filterRows(result.rows, block.where);
  if (block.type === "chart") errors.push(...validateChart(block, { rows, column }));
  if (block.type === "stat") {
    errors.push(...validateAggregate(block, column));
    if (block.comparison !== undefined) {
      errors.push(...validateBlock({ type: "stat", ...block.comparison }, results));
    }
  }
  if (block.type === "table") errors.push(...validateTable(block, { rows, column }));
  return errors;
}

type Source = { rows: Row[]; column: (name: string) => ResultColumn | undefined };
function validateTable(block: z.infer<typeof tableSchema>, { rows, column }: Source): string[] {
  const errors: string[] = [];
  if (block.columns.length > BLOCK_LIMITS.tableColumns)
    errors.push(`tabela com mais de ${BLOCK_LIMITS.tableColumns} colunas.`);
  for (const name of block.columns) column(name);
  if (block.sortBy !== undefined) column(block.sortBy.column);
  if ((block.limit ?? rows.length) > BLOCK_LIMITS.tableRows)
    errors.push(`limite acima de ${BLOCK_LIMITS.tableRows} linhas.`);
  return errors;
}

function validateWhere(where: Where, column: (name: string) => ResultColumn | undefined): string[] {
  const errors: string[] = [];
  for (const condition of where ?? []) {
    const found = column(condition.column);
    if (found === undefined) continue;
    const ordered = ["<", "<=", ">", ">="].includes(condition.op);
    if (numeric(found) !== (typeof condition.value === "number"))
      errors.push(`o filtro em "${condition.column}" tem tipo incompatível.`);
    if (ordered && !numeric(found) && found.type !== "date")
      errors.push(`"${condition.op}" não se aplica à coluna de texto "${condition.column}".`);
  }
  return errors;
}

function validateAggregate(
  { column: name, aggregate }: z.infer<typeof statSchema>,
  column: (name: string) => ResultColumn | undefined,
): string[] {
  const found = column(name);
  if (found === undefined) return [];
  return NUMERIC_AGGREGATES_ONLY.has(aggregate) && !numeric(found)
    ? [`"${aggregate}" exige coluna numérica; "${name}" é ${found.type}.`]
    : [];
}

type Chart = z.infer<typeof chartSchema>;
function validateSeries(block: Chart, column: Source["column"]): string[] {
  const errors: string[] = [];
  if (block.series.length > BLOCK_LIMITS.series)
    errors.push(`no máximo ${BLOCK_LIMITS.series} séries por gráfico.`);
  for (const series of block.series) {
    const found = column(series.column);
    if (found !== undefined && !numeric(found))
      errors.push(`a série "${series.column}" não é numérica.`);
  }
  const axes = new Set(block.series.map((series) => series.axis ?? "left"));
  if (axes.has("right") && !axes.has("left"))
    errors.push("o eixo direito exige ao menos uma série no eixo esquerdo.");
  if (block.layout === "stacked") {
    const marks = new Set(block.series.map((series) => series.mark));
    if (marks.has("line") || marks.size > 1)
      errors.push("empilhar exige séries só de barra ou só de área.");
  }

  return errors;
}
function validateSplit(block: Chart, { rows, column }: Source): string[] {
  const errors: string[] = [];
  if (block.splitBy !== undefined) {
    const split = column(block.splitBy);
    if (split !== undefined && numeric(split))
      errors.push(`splitBy "${block.splitBy}" é numérico; use uma coluna de texto.`);
    if (block.series.length > 1) errors.push("splitBy aceita uma única série.");
    const splitValues = new Set(rows.map((row) => row[block.splitBy ?? ""])).size;
    if (splitValues > BLOCK_LIMITS.splitValues)
      errors.push(
        `splitBy "${block.splitBy}" tem ${splitValues} valores; o máximo é ${BLOCK_LIMITS.splitValues}. Filtre ou agrupe a consulta.`,
      );
  }
  return errors;
}
function validateChart(block: Chart, source: Source): string[] {
  const { rows, column } = source;
  const errors = [...validateSeries(block, column), ...validateSplit(block, source)];
  const category = column(block.x);
  if (category && numeric(category)) errors.push("O eixo x exige texto, mês ou data.");
  if (category === undefined) return errors;
  const categories = new Set(rows.map((row) => row[block.x]));
  const onlyBars = block.series.every((series) => series.mark === "bar");
  const limit = onlyBars ? BLOCK_LIMITS.barCategories : BLOCK_LIMITS.linePoints;
  if (categories.size > limit)
    errors.push(
      `o eixo x "${block.x}" tem ${categories.size} valores; o máximo para ${onlyBars ? "barras" : "linha/área"} é ${limit}. Agrupe a consulta ou use uma tabela.`,
    );
  if (categories.size === 0) errors.push("o gráfico não tem linhas para desenhar.");
  const keyed = new Set(
    rows.map((row) =>
      JSON.stringify([row[block.x], block.splitBy === undefined ? null : row[block.splitBy]]),
    ),
  );
  if (keyed.size < rows.length)
    errors.push(
      `há linhas repetidas para o mesmo "${block.x}"${block.splitBy ? ` e "${block.splitBy}"` : ""}; use splitBy com a outra dimensão ou consulte agrupando só por "${block.x}".`,
    );
  return errors;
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
