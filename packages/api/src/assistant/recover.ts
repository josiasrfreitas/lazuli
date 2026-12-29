import { SourceError } from "./sources/contract.js";
import { z } from "zod/v4";
import type { AnswerPart, ChartStyle, TableStyle } from "./answer.js";
import { part, type NumberRequest } from "./part-schema.js";
import {
  decode,
  problem,
  describe,
  type Decoded,
  type PieceNote,
  type Reader,
  partLimit,
  columnLimit,
  titleLimit,
} from "./parts.js";
import {
  chartColumns,
  chartProblem,
  foldedSeries,
  maxCategories,
  seriesCount,
  withoutEcho,
} from "./chart.js";
import { reasonFor, refusalNote, tableNote } from "./reasons.js";
import { chartProjection, tableProjection, PartError } from "./visuals.js";
import type { Result } from "./result.js";
import { cutShort, sumProblem } from "./summable.js";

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
const tableTitle = "Dados da consulta";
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
      title: tableTitle,
      width: "full",
      columns,
      style: null,
    },
    source,
  );
}

function totalReason(name: string, source: Result): string {
  if (cutShort(source)) return "a lista mostra só uma parte dos registros";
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

type Recovery = {
  piece: Visual | NumberRequest;
  /** Told to the person beside the piece. */
  note?: string | undefined;
  /** Told to the model in the next turn. */
  remember: string;
  switched?: boolean;
};
/** A recovery beside the piece that it stands for. */
type Repair = Recovery & { asked: object };

async function availableSource(id: string, context: Reader): Promise<Result | undefined> {
  if (!/^r[1-9]\d*$/u.test(id)) return;
  try {
    return context.results.get(id) ?? (await context.conversation.result(id));
  } catch (error) {
    if (!(error instanceof SourceError)) throw error;
    return;
  }
}

function asTable(
  input: Request,
  { source, problem }: { source: Result; problem: string },
): Recovery | undefined {
  const piece = plainTable(input, source);
  if (!piece) return;
  const remember = refusalNote(input, { problem, instead: "uma tabela" });
  return { piece, switched: true, note: tableNote(problem), remember };
}

type Refused = { context: Reader; problem: string };
async function stands(piece: NumberRequest, context: Reader): Promise<boolean> {
  const { problems } = await decode(JSON.stringify({ parts: [piece] }), context);
  return problems.length === 0;
}
async function repairNumbers(
  value: object,
  { context, problem }: Refused,
): Promise<Recovery | undefined> {
  const piece = part.safeParse(value).data;
  if (piece?.type !== "numbers") return;
  // Without the comparison, the numbers themselves may still stand.
  const alone = { ...piece, items: piece.items.map((item) => ({ ...item, compare: null })) };
  const compared = piece.items.some((item) => item.compare !== null);
  if (compared && (await stands(alone, context)))
    return {
      piece: alone,
      note: "Mostro sem a comparação porque " + reasonFor(problem) + ".",
      remember: refusalNote(value, { problem, instead: "o quadro sem a comparação" }),
    };
  const items = piece.items.flatMap((item) => (item.compare ? [item, item.compare] : [item]));
  const id = items[0]?.result ?? "";
  const source = await availableSource(id, context);
  const columns = items.filter((item) => item.result === id).map((item) => item.column);
  const table = {
    type: "table" as const,
    result: id,
    width: piece.width,
    style: null,
    title: tableTitle,
    columns: [...new Set(columns)],
  };
  const fixed = source && asTable(table, { source, problem });
  return fixed && { ...fixed, remember: refusalNote(value, { problem, instead: "uma tabela" }) };
}

async function repairPart(
  value: object,
  { context, problem }: Refused,
): Promise<Recovery | undefined> {
  const input = request.safeParse(value).data;
  if (!input) return repairNumbers(value, { context, problem });
  const source = await availableSource(input.result, context);
  if (!source) return;
  const piece = simplify(input, source);
  if (!piece) return asTable(input, { source, problem });
  const remember = refusalNote(input, { problem, instead: "o mesmo conteúdo sem esse ajuste" });
  return { piece, note: totalNote(input, { piece, source }), remember };
}

type ChartRequest = Extract<Visual, { type: "chart" }>;
/** The refusal of a chart whose only fault is having more series than can be told apart. */
function tooManySeries(chart: ChartRequest, source: Result): string | undefined {
  const names = new Set(source.columns.map(({ name }) => name));
  if (!chartColumns(chart).every((name) => names.has(name))) return;
  if (seriesCount(chart, source.rows) <= maxCategories || foldedSeries(chart, source)) return;
  const problem = chartProblem(chart, source);
  return problem?.code === "chart_many_series" ? problem.text : undefined;
}

function mapNote(chart: ChartRequest, source: Result): string {
  const reason = reasonFor(sumProblem(source, chart.y)?.text ?? "");
  return `São ${seriesCount(chart, source.rows)} séries, e ${reason}. Mostro em mapa de calor.`;
}

/** Too many series of what does not add up: every cell of a heat map, or a table when not even that. */
async function crowded(value: object, context: Reader): Promise<Recovery | undefined> {
  const read = part.safeParse(value).data;
  if (read?.type !== "chart" || read.split === null || read.form === "heatmap") return;
  const source = await availableSource(read.result, context);
  const problem = source && tooManySeries(read, source);
  if (!source || !problem) return;
  const map = simplify({ ...read, form: "heatmap" }, source);
  if (!map) return asTable(read, { source, problem });
  return {
    piece: map,
    note: mapNote(read, source),
    remember: refusalNote(read, { problem, instead: "um mapa de calor" }),
  };
}

function addNotes(
  parts: object[],
  { repairs, original }: { repairs: Recovery[]; original: Pick<Decoded, "alternative"> },
): void {
  const notes = new Set<string>();
  for (const fixed of repairs) {
    if (!fixed.note) continue;
    if (fixed.switched && original.alternative) notes.add(fixed.note);
    else {
      const after = parts.indexOf(fixed.piece) + 1;
      if (parts.length < partLimit) parts.splice(after, 0, { type: "text", text: fixed.note });
      else if (!prependText(parts.slice(after), fixed.note) && "title" in fixed.piece) {
        // At the six-part limit, keep the notice on its own visual.
        fixed.piece.title = (fixed.piece.title + " — " + fixed.note).slice(0, titleLimit);
      }
    }
  }
  if (notes.size > 0) addNote(parts, [...notes].join(" "));
}
function addNote(parts: object[], text: string): void {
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

function partsOf(raw: string): object[] {
  const { parts } = JSON.parse(raw) as { parts?: object[] };
  return Array.isArray(parts) && parts.length <= partLimit ? parts : [];
}

/** Settles here what has one honest answer, so that the model is not asked again for it. */
async function settle(parts: object[], context: Reader): Promise<Repair[]> {
  const repairs: Repair[] = [];
  for (const [index, value] of parts.entries()) {
    const fixed = await crowded(value, context);
    if (!fixed) continue;
    repairs.push({ ...fixed, asked: value });
    parts[index] = fixed.piece;
  }
  if (repairs.length > 0) addNotes(parts, { repairs, original: { alternative: false } });
  return repairs;
}

/** Each refused piece in its own place, as near to what was asked as the data allows. */
async function repaired(
  parts: object[],
  { context, original }: { context: Reader; original: Decoded },
): Promise<Repair[]> {
  const repairs: Repair[] = [];
  for (const [index, value] of parts.entries()) {
    const prefix = `Peça ${index + 1} — `;
    const problem = original.problems.find((issue) => issue.startsWith(prefix));
    const fixed = problem === undefined ? undefined : await repairPart(value, { context, problem });
    if (!fixed) continue;
    repairs.push({ ...fixed, asked: value });
    parts[index] = fixed.piece;
  }
  return repairs;
}

/** One line for each piece, with every reason that it has to give. */
function notesOf(
  parts: object[],
  { notes, repairs }: { notes: string[]; repairs: Repair[] },
): string[] {
  return parts.flatMap((part, index) => {
    const remembered = repairs.find(({ piece }) => piece === part)?.remember;
    return [remembered, notes[index]].filter(Boolean).join(" ") || [];
  });
}

/** The log keeps what the model sent: what was settled here as asked, and no text of our own. */
function telling(
  parts: object[],
  { asked, repairs, tell }: { asked: object[]; repairs: Repair[]; tell: PieceNote | undefined },
): PieceNote {
  return (record, position) => {
    const part = parts[position];
    const fixed = repairs.find(({ piece }) => piece === part);
    if (fixed)
      tell?.({ ...describe(fixed.asked), outcome: "adapted", code: "chart_many_series" }, position);
    else if (!part || asked.includes(part)) tell?.(record, position);
  };
}

// Keep the diagnostic for the one model rewrite. Only validated candidates go
// back through decoding, so history never stores projected values or revealed names.
export async function decodeResponse(
  answered: string,
  { tell, ...context }: Reader & { tell?: PieceNote },
): Promise<Decoded> {
  const parts = partsOf(answered);
  const asked = [...parts];
  const settled = await settle(parts, context);
  const raw = settled.length > 0 ? JSON.stringify({ parts }) : answered;
  const decoded = await decode(raw, {
    ...context,
    tell: telling(parts, { asked, repairs: settled, tell }),
  });
  const original = {
    ...decoded,
    notes: notesOf(parts, { notes: decoded.notes, repairs: settled }),
  };
  if (original.unknown || original.problems.length === 0) return original;
  const repairs = await repaired(parts, { context, original });
  if (repairs.length === 0) return original;
  addNotes(parts, { repairs, original });
  const recovered = await decode(JSON.stringify({ parts }), context);
  if (recovered.unknown || recovered.alternative) return original;
  return {
    ...recovered,
    notes: notesOf(parts, { notes: recovered.notes, repairs: [...settled, ...repairs] }),
    problems: original.problems,
    ...(original.refused ? { refused: original.refused } : {}),
    recovered: true,
    refusedTotal: repairs.some((fixed) => /ficou sem total/u.test(fixed.note ?? "")),
    alternative: !!original.alternative && repairs.some((fixed) => fixed.switched),
  };
}
