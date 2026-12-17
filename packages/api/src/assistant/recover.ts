import { SourceError } from "./sources/contract.js";
import { z } from "zod/v4";
import type { AnswerPart, ChartStyle, TableStyle } from "./answer.js";
import { part } from "./part-schema.js";
import {
  decode,
  problem,
  type Decoded,
  type Reader,
  partLimit,
  columnLimit,
  titleLimit,
} from "./parts.js";
import { chartColumns, timeRequired, withoutEcho } from "./chart.js";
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
  const read = part.safeParse(input).data;
  if (!read || read.type === "text" || read.type === "numbers") return;
  const piece = withoutEcho(read);
  if (problem(piece, source)) return;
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

function totalReason(name: string, source: Result): string {
  const unit = source.columns.find((column) => column.name === name)?.unit;
  if (unit === "%" || /(?:^|_)(?:percentual|porcentagem|pct|percent)(?:_|$)/iu.test(name))
    return "percentuais não se somam";
  if (/(?:^|_)(?:m[eé]dia|avg|average)(?:_|$)/iu.test(name)) return "médias não se somam";
  return "não consegui confirmar que os valores podem ser somados sem repetição";
}

function totalNote(
  input: Request,
  { piece, source }: { piece: Visual; source: Result },
): string | undefined {
  const requested = input.style?.totals;
  if (piece.type !== "table" || !Array.isArray(requested)) return;
  const reasons = new Map<string, string[]>();
  for (const [index, name] of piece.columns.entries()) {
    if (!requested.includes(name) || piece.style?.totals.includes(name)) continue;
    const reason = totalReason(name, source);
    const positions = reasons.get(reason) ?? [];
    positions.push(String(index + 1));
    reasons.set(reason, positions);
  }
  return formatTotals(reasons);
}

function formatTotals(reasons: Map<string, string[]>): string | undefined {
  const notes = [];
  for (const [reason, positions] of reasons) {
    const where = positions.length === 1 ? "na coluna " : "nas colunas ";
    notes.push(
      "A tabela ficou sem total " +
        where +
        new Intl.ListFormat("pt-BR").format(positions) +
        " porque " +
        reason +
        ".",
    );
  }
  return notes.join(" ") || undefined;
}

type Recovery = { piece: Visual; note?: string | undefined; switched?: boolean };
function restore(
  input: Request,
  { source, alternative }: { source: Result; alternative: boolean },
): Recovery | undefined {
  const piece = simplify(input, source);
  if (piece) return { piece, note: totalNote(input, { piece, source }) };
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

function addNotes(
  parts: object[],
  { repairs, original }: { repairs: Recovery[]; original: Decoded },
): void {
  const notes = new Set<string>();
  for (const fixed of repairs) {
    if (!fixed.note) continue;
    if (fixed.switched) notes.add(fixed.note);
    else {
      const after = parts.indexOf(fixed.piece) + 1;
      if (parts.length < partLimit) parts.splice(after, 0, { type: "text", text: fixed.note });
      else if (!prependText(parts.slice(after), fixed.note)) {
        // At the six-part limit, keep the notice on its own table.
        fixed.piece.title = (fixed.piece.title + " — " + fixed.note).slice(0, titleLimit);
      }
    }
  }
  addNote(parts, { notes, original });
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
  if (prependText(parts, text)) return;
  const first = parts.find((item) => item && typeof item === "object" && "title" in item);
  if (first && "title" in first) first.title = text;
}
function prependText(parts: object[], text: string): boolean {
  for (const piece of parts) {
    if (piece && typeof piece === "object" && "text" in piece && typeof piece.text === "string") {
      piece.text = text + "\n\n" + piece.text;
      return true;
    }
  }
  return false;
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
  addNotes(parts, { repairs, original });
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
