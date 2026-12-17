import { shownColumn } from "../../src/assistant/presentation.js";
import type { Result } from "../../src/assistant/result.js";
import { PartError, requirePart } from "../../src/assistant/visuals.js";
import type { Context } from "./layers-draft.js";
import { resolveLayers } from "./layers.js";
import { bind, loaded, phrase, requireColumn, showCell, type At, type Bound } from "./view-bind.js";
import type { DrawnPiece, DrawnView } from "./view-drawn.js";
import type { Leaf, Piece, View } from "./view-schema.js";

/*
 * Checks a composed view piece by piece. A piece that fails leaves alone, with the reason; a group
 * with nothing left in it leaves too.
 */

const maxDepth = 6;
const maxRepeated = 50;
const maxPieces = 400;
const maxItems = 50;
const maxColumns = 8;
const titleLimit = 160;
const WHOLE = 100;

type Place = {
  at: At;
  depth: number;
  context: Context;
  tally: { pieces: number; dropped: number; problems: Set<string> };
};
type Of<Name extends Leaf["piece"]> = Extract<Leaf, { piece: Name }>;

function figure({ shown }: Bound, name: string): number {
  requirePart(typeof shown.value === "number", `${name} precisa de um número.`);
  return shown.value;
}

async function drawNumber(piece: Of<"number">, place: Place): Promise<DrawnPiece> {
  const value = await bind(piece.value, place);
  figure(value, "number");
  const compare = piece.compare === null ? null : await bind(piece.compare, place);
  if (compare) {
    figure(compare, "compare");
    requirePart(compare.shown.kind === value.shown.kind, "compare só medidas na mesma unidade.");
  }
  return {
    piece: "number",
    label: await phrase(piece.label, place),
    value: value.shown,
    compare: compare?.shown ?? null,
  };
}

/** What a bar is measured against: what was asked, or the largest of the ones beside it. */
async function wholeOf(
  piece: Of<"bar">,
  { value, place }: { value: Bound; place: Place },
): Promise<number> {
  if (piece.of !== null) {
    const of = await bind(piece.of, place);
    requirePart(of.shown.kind === value.shown.kind, "of precisa da unidade de value.");
    return figure(of, "of");
  }
  if (value.shown.kind === "percent") return WHOLE;
  const { at, context } = place;
  requirePart(
    at !== null && at.result === value.result,
    "diga em of qual é o total, ou use bar em repeat.",
  );
  const { result, column } = value;
  const beside = result.rows.map((row) =>
    showCell({ value: row[column], column, result }, context),
  );
  return Math.max(...beside.map((shown) => (typeof shown.value === "number" ? shown.value : 0)));
}
async function drawBar(piece: Of<"bar">, place: Place): Promise<DrawnPiece> {
  const value = await bind(piece.value, place);
  const amount = figure(value, "bar");
  const whole = await wholeOf(piece, { value, place });
  const share = whole > 0 ? Math.min(Math.max(amount / whole, 0), 1) : 0;
  return { piece: "bar", label: await phrase(piece.label, place), value: value.shown, share };
}

async function drawSpark(piece: Of<"spark">, { context }: Place): Promise<DrawnPiece> {
  const { result: id, y: column, label } = piece;
  const result = await loaded(id, context);
  requirePart(requireColumn({ id, result }, column).type === "number", "spark exige uma medida.");
  requirePart(result.rows.length > 1, "spark exige ao menos duas linhas, em ordem de tempo.");
  const cells = result.rows.map((row) => showCell({ value: row[column], column, result }, context));
  const last = cells.findLast(({ value }) => value !== null);
  requirePart(last !== undefined, "spark está sem valores.");
  const values = cells.map(({ value }) => (typeof value === "number" ? value : null));
  return { piece: "spark", label: context.reveal(label), values, last };
}

async function drawTimeline(piece: Of<"timeline">, place: Place): Promise<DrawnPiece> {
  const { context } = place;
  const { result: id, date } = piece;
  const result = await loaded(id, context);
  requireColumn({ id, result }, date);
  const dated = result.rows
    .flatMap((row) => {
      const value = row[date];
      return typeof value === "string" && /^\d{4}-\d{2}/u.test(value) ? [{ row, date: value }] : [];
    })
    .toSorted((left, right) => left.date.localeCompare(right.date));
  requirePart(dated.length > 0, "timeline exige uma coluna de data.");
  const items = [];
  for (const item of dated.slice(0, maxItems)) {
    const here = { ...place, at: { id, result, row: item.row } };
    items.push({
      date: item.date,
      title: await phrase(piece.title, here),
      note: piece.note === null ? null : await phrase(piece.note, here),
    });
  }
  return { piece: "timeline", items, total: dated.length };
}

async function drawTable(piece: Of<"table">, { context }: Place): Promise<DrawnPiece> {
  const { result: id, columns } = piece;
  const result = await loaded(id, context);
  requirePart(
    columns.length > 0 && columns.length <= maxColumns && new Set(columns).size === columns.length,
    "use de uma a oito colunas, sem repetir.",
  );
  const known = columns.map((column) => requireColumn({ id, result }, column));
  return {
    piece: "table",
    heads: known.map((column) => ({
      label: headOf(column, { result, context }),
      number: column.type === "number",
    })),
    rows: result.rows
      .slice(0, maxItems)
      .map((row) =>
        columns.map((column) => showCell({ value: row[column], column, result }, context)),
      ),
    total: result.rows.length,
  };
}
function headOf(
  column: Result["columns"][number],
  { result, context }: { result: Result; context: Context },
): string {
  const { label } = shownColumn(column, { result, labels: context.labels });
  return label === undefined ? column.name : context.reveal(label);
}

async function drawChart({ chart }: Of<"chart">, { context, tally }: Place): Promise<DrawnPiece> {
  const { chart: drawn, problems } = await resolveLayers(chart, context);
  for (const problem of problems) tally.problems.add(problem);
  if (!drawn) throw new PartError(problems.at(-1) ?? "gráfico recusado.");
  return { piece: "chart", chart: drawn };
}

async function drawLeaf(piece: Leaf, place: Place): Promise<DrawnPiece> {
  switch (piece.piece) {
    case "text": {
      return { piece: "text", role: piece.role, text: await phrase(piece.text, place) };
    }
    case "tag": {
      return { piece: "tag", tone: piece.tone, text: await phrase(piece.text, place) };
    }
    case "number": {
      return drawNumber(piece, place);
    }
    case "bar": {
      return drawBar(piece, place);
    }
    case "spark": {
      return drawSpark(piece, place);
    }
    case "timeline": {
      return drawTimeline(piece, place);
    }
    case "table": {
      return drawTable(piece, place);
    }
    case "chart": {
      return drawChart(piece, place);
    }
  }
}

async function drawRepeat(
  { result: id, limit, child }: Extract<Piece, { piece: "repeat" }>,
  place: Place,
): Promise<DrawnPiece | null> {
  requirePart(!place.at, "repeat não entra dentro de repeat. Junte os dados antes.");
  requirePart(Number.isInteger(limit) && limit > 0, "limit é um inteiro positivo.");
  const result = await loaded(id, place.context);
  requirePart(result.rows.length > 0, `${id} está vazio.`);
  const rows = result.rows.slice(0, Math.min(limit, maxRepeated));
  const children = [];
  for (const row of rows) {
    const drawn = await draw(child, { ...place, at: { id, result, row } });
    if (drawn) children.push(drawn);
  }
  if (children.length === 0) return null;
  const total = result.rows.length;
  return {
    piece: "stack",
    children,
    ...(total > rows.length ? { notice: { shown: rows.length, total } } : {}),
  };
}

async function passes(
  { value, test, than }: Extract<Piece, { piece: "when" }>,
  place: Place,
): Promise<boolean> {
  const { result, column } = await bind(value, place);
  // Compared as the model read it: before names, codes and units are put into words.
  const raw = (place.at?.result === result ? place.at.row : result.rows[0])?.[column] ?? null;
  if (test === "eq" || test === "ne") return (String(raw) === String(than)) === (test === "eq");
  requirePart(typeof raw === "number" && typeof than === "number", "gt e lt comparam números.");
  return test === "gt" ? raw > than : raw < than;
}

async function drawGroup(
  piece: Extract<Piece, { children: Piece[] }>,
  place: Place,
): Promise<DrawnPiece | null> {
  const children: DrawnPiece[] = [];
  for (const child of piece.children) {
    const drawn = await draw(child, place);
    if (drawn) children.push(drawn);
  }
  if (children.length === 0) return null;
  if (piece.piece !== "card") return { piece: piece.piece, children };
  return {
    piece: "card",
    title: piece.title === null ? null : await phrase(piece.title, place),
    children,
  };
}

async function draw(piece: Piece, outer: Place): Promise<DrawnPiece | null> {
  const place = { ...outer, depth: outer.depth + 1 };
  const { tally } = place;
  try {
    tally.pieces += 1;
    requirePart(place.depth <= maxDepth, "use até 6 níveis de peças.");
    requirePart(tally.pieces <= maxPieces, "peças demais. Reduza o repeat.");
    if ("children" in piece) return await drawGroup(piece, place);
    if (piece.piece === "repeat") return await drawRepeat(piece, place);
    if (piece.piece === "when")
      return (await passes(piece, place)) ? await draw(piece.child, place) : null;
    return await drawLeaf(piece, place);
  } catch (error) {
    if (!(error instanceof PartError)) throw error;
    // The same mistake in every repeated row is one mistake.
    tally.problems.add(`${piece.piece}: ${error.message}`);
    tally.dropped += 1;
    return null;
  }
}

export async function resolveView(
  { title, root }: View,
  context: Context,
): Promise<{ view: DrawnView | null; problems: string[] }> {
  if (!title.trim() || title.length > titleLimit || /[\r\n]/u.test(title))
    return { view: null, problems: ["use um título de uma linha."] };
  const tally = { pieces: 0, dropped: 0, problems: new Set<string>() };
  const drawn = await draw(root, { at: null, depth: 0, context, tally });
  const problems = [...tally.problems];
  if (!drawn) return { view: null, problems };
  return {
    problems,
    view: { title: context.reveal(title), root: drawn, dropped: problems.length },
  };
}
