import { SourceError } from "./sources/contract.js";
import { z } from "zod/v4";
import type { AnswerPart, ChartStyle, TableStyle } from "./answer.js";
import { part } from "./part-schema.js";
import { decode, problem, type Decoded, type Reader, partLimit, columnLimit } from "./parts.js";
import { chartColumns, timeRequired } from "./chart.js";
import { chartProjection, tableProjection, PartError } from "./visuals.js";
import type { Result } from "./result.js";

type Visual = Extract<AnswerPart, { type: "chart" | "table" }>;
const tableDefaults: TableStyle = {
  bars: [],
  totals: [],
  sort: null,
  rows: null,
  emphasis: null,
  groupBy: null,
  density: "normal",
};
const chartDefaults: ChartStyle = {
  sort: "as-given",
  top: null,
  labels: "none",
  legend: "auto",
  highlight: [],
  reference: null,
  palette: "categorical",
  subtitle: null,
};
const request = z
  .object({
    type: z.enum(["table", "chart"]),
    result: z.string(),
    style: z.preprocess(
      (value) => (typeof value === "object" && !Array.isArray(value) ? value : null),
      z.record(z.string(), z.unknown()).nullable(),
    ),
  })
  .passthrough();
type Request = z.infer<typeof request>;

function valid(input: object, source: Result): Visual | undefined {
  const piece = part.safeParse(input).data;
  if (!piece || piece.type === "text" || piece.type === "numbers" || problem(piece, source)) return;
  try {
    if (piece.type === "table") tableProjection(piece, source);
    else chartProjection(piece, source);
    return piece;
  } catch (error) {
    if (!(error instanceof PartError)) throw error;
    return;
  }
}

function simplify(input: Request, source: Result): Visual | undefined {
  const base = valid({ ...input, style: null }, source);
  if (!base || !input.style) return base;
  let piece = base;
  const defaults = base.type === "table" ? tableDefaults : chartDefaults;
  for (const [key, value] of Object.entries(input.style)) {
    if (!Object.hasOwn(defaults, key)) continue;
    if (key === "totals" && Array.isArray(value)) continue;
    const style = { ...(piece.style ?? defaults), [key]: value };
    piece = valid({ ...base, style }, source) ?? piece;
  }
  return withTotals(piece, { source, requested: input.style });
}
function withTotals(
  piece: Visual,
  { source, requested }: { source: Result; requested: Request["style"] },
): Visual {
  if (piece.type === "table" && Array.isArray(requested?.totals)) {
    const totals: string[] = [];
    for (const column of piece.columns) {
      if (!requested.totals.includes(column)) continue;
      const style = { ...(piece.style ?? tableDefaults), totals: [...totals, column] };
      const next = valid({ ...piece, style }, source);
      if (next) {
        totals.push(column);
        piece = next;
      }
    }
  }
  return piece;
}

function plainTable(input: Request, source: Result): Visual | undefined {
  const piece = part.safeParse({ ...input, style: null }).data;
  const available = source.columns.map((column) => column.name);
  let requested = available;
  if (piece?.type === "chart") requested = chartColumns(piece);
  if (piece?.type === "table") requested = piece.columns;
  const names = [...new Set(requested)].filter((name) => available.includes(name));
  const columns = (names.length > 0 ? names : available).slice(0, columnLimit);
  return valid(
    {
      type: "table",
      result: input.result,
      title: "Dados da consulta",
      width: "full",
      columns,
      style: null,
    },
    source,
  );
}

function refusedTotal(input: Request, piece: Visual): boolean {
  const requested = input.style?.totals;
  return (
    piece.type === "table" &&
    Array.isArray(requested) &&
    requested.some((name) => typeof name !== "string" || !piece.style?.totals.includes(name))
  );
}

type Recovery = { piece: Visual; note?: string; switched?: boolean };
function restore(
  input: Request,
  { source, alternative }: { source: Result; alternative: boolean },
): Recovery | undefined {
  const piece = simplify(input, source);
  if (piece)
    return refusedTotal(input, piece)
      ? { piece, note: "Uma das colunas pedidas não pode ser somada." }
      : { piece };
  if (!alternative) return;
  const table = plainTable(input, source);
  if (table)
    return {
      piece: table,
      switched: true,
      note: "Esse formato não serve para estes dados. Mostro os valores em tabela.",
    };
}

async function availableSource(input: Request, context: Reader): Promise<Result | undefined> {
  if (!/^r[1-9]\d*$/u.test(input.result)) return;
  try {
    return context.results.get(input.result) ?? (await context.conversation.result(input.result));
  } catch (error) {
    if (!(error instanceof SourceError)) throw error;
    return;
  }
}

function numberTable(value: object): Request | undefined {
  const piece = part.safeParse(value).data;
  if (piece?.type !== "numbers") return;
  const items = piece.items.flatMap((item) => (item.compare ? [item, item.compare] : [item]));
  const result = items[0]?.result;
  if (!result || items.some((item) => item.result !== result)) return;
  return {
    type: "table",
    result,
    width: "full",
    title: "Dados da consulta",
    style: null,
    columns: [...new Set(items.map((item) => item.column))],
  };
}

async function repairPart(
  value: object,
  { context, alternative }: { context: Reader; alternative: boolean },
): Promise<Recovery | undefined> {
  const input = request.safeParse(value).data;
  if (!input) {
    const table = alternative ? numberTable(value) : undefined;
    if (!table) return;
    const data = await availableSource(table, context);
    const piece = data && plainTable(table, data);
    return piece
      ? {
          piece,
          switched: true,
          note: "Estes dados não cabem em um indicador. Veja os valores em tabela.",
        }
      : undefined;
  }
  const source = await availableSource(input, context);
  return source ? restore(input, { source, alternative }) : undefined;
}

function addNote(
  parts: object[],
  { notes, original }: { notes: Set<string>; original: Decoded },
): void {
  if (notes.size === 0) return;
  const text = original.problems.some((issue) => issue.endsWith(timeRequired))
    ? "Para mostrar a evolução, preciso de datas ou meses. Veja os valores em tabela."
    : [...notes].join(" ");
  if (parts.length < partLimit) {
    parts.unshift({ type: "text", text });
    return;
  }
  prependNote(parts, text);
}
function prependNote(parts: object[], text: string): void {
  for (const piece of parts) {
    if (piece && typeof piece === "object" && "text" in piece && typeof piece.text === "string") {
      piece.text = text + "\n\n" + piece.text;
      return;
    }
  }
  const first = parts.find((item) => item && typeof item === "object" && "title" in item);
  if (first && "title" in first) first.title = text;
}

// Keep the diagnostic for the one model rewrite. Only validated candidates go
// back through decoding, so history never stores projected values or revealed names.
export async function decodeResponse(raw: string, context: Reader): Promise<Decoded> {
  const original = await decode(raw, context);
  if (original.unknown || original.problems.length === 0) return original;
  const { parts } = JSON.parse(raw) as { parts: object[] };
  const repairs: Recovery[] = [];
  for (const [index, value] of parts.entries()) {
    if (!original.alternative && original.answer[index] !== null) continue;
    const fixed = await repairPart(value, { context, alternative: !!original.alternative });
    if (!fixed) continue;
    repairs.push(fixed);
    parts[index] = fixed.piece;
  }
  if (repairs.length === 0) return original;
  const notes = new Set(repairs.flatMap((fixed) => (fixed.note ? [fixed.note] : [])));
  addNote(parts, { notes, original });
  const recovered = await decode(JSON.stringify({ parts }), context);
  if (recovered.unknown || recovered.alternative) return original;
  return {
    ...recovered,
    problems: original.problems,
    recovered: true,
    refusedTotal: repairs.some((fixed) => !!fixed.note && !fixed.switched),
    alternative: repairs.some((fixed) => fixed.switched),
  };
}
