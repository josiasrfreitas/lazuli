import type { Block, ChatUIMessage } from "@lazuli/api";

import type { CatalogResult, ColumnType, Results, Row } from "../catalog-blocks/spec";
import type { Pin } from "../inicio/home/preferences";
import scenarioData from "./scenario-data.json";

/*
 * Laboratory scenario results (synthetic, labelled on screen) for what the real data of this
 * checkout cannot show: volume (24 months, 20 stages, a 50-row table with long names, six pinned
 * charts) and the partial case (students counted, attendance and grades not yet recorded). Shapes
 * follow the catalog items the views read (columns, types, labels), so the renderer cannot tell
 * them from a real read. Finance scenarios are synthetic too: this database lost its contracts.
 *
 * The tables live in `scenario-data.json`: deterministic numbers that look measured but never
 * change between renders. Ages there stay alphabetical on purpose (the order the old answer
 * showed); the renderer puts them in order.
 */

type Period = Extract<CatalogResult, { status: "ok" }>["period"];
type Column = { name: string; label: string; type: ColumnType };
type ResultData = { item: string; columns: Column[]; rows: Row[]; period?: Period };
type ResultKey = keyof typeof scenarioData.results | "indicadoresParciais";
type Exchange = {
  questionId: string;
  question: string;
  answerId: string;
  text: string;
  reads: { id: string; title: string; result: ResultKey }[];
  blocks: Block[];
};
type ScenarioData = {
  results: Record<Exclude<ResultKey, "indicadoresParciais">, ResultData>;
  conversations: { dense: Exchange[]; sparse: Exchange[] };
};

const DATA = scenarioData as ScenarioData;
const NO_PERIOD: Period = { kind: "none" };

function okResult(data: ResultData): CatalogResult {
  const { item, columns, rows } = data;
  const period = data.period ?? NO_PERIOD;
  return {
    status: "ok",
    item,
    columns: columns.map((column) => ({ ...column, identifiesPerson: false })),
    rows: rows.map((row) => ({ ...row })),
    period,
    model: {
      item,
      period,
      rowCount: rows.length,
      truncated: false,
      columns: columns.map((column) => ({ ...column, nulls: 0 })),
    },
  };
}

/** The partial case: students counted, attendance, grades and health not yet recorded. */
function partialIndicators(): ResultData {
  const dense = DATA.results.indicadores;
  return {
    ...dense,
    rows: dense.rows.map((row) => ({
      ...row,
      frequencia_pct: null,
      nota_media: null,
      saude_media: null,
      ocorrencias: 0,
    })),
  };
}

function result(key: ResultKey): CatalogResult {
  return okResult(key === "indicadoresParciais" ? partialIndicators() : DATA.results[key]);
}

/** The results of a pinned view in a dense scenario, by the view's result ids. */
export function scenarioViewResults(view: string): Results | undefined {
  const byView: Record<string, () => Results> = {
    indicadores: () => ({ indicadores: result("indicadores") }),
    demanda: () => ({ demanda: result("demanda") }),
    cobertura: () => ({ cobertura: result("cobertura") }),
    retencao: () => ({ retencao: result("retencao") }),
    saude: () => ({ saude: result("saude") }),
    "receita-mensal": () => ({ receita: result("receita") }),
    parcelas: () => ({ parcelas: result("parcelas") }),
    vencido: () => ({ saldo: result("saldoVencido"), faixas: result("atrasoPorFaixa") }),
  };
  const aliases: Record<string, string> = {
    "pedagogico.indicadores": "indicadores",
    "pedagogico.permanencia": "retencao",
    "pedagogico.composicao": "saude",
    "pedagogico.espera": "demanda",
    "financeiro.posicao": "vencido",
    "financeiro.parcelas": "parcelas",
  };
  return byView[aliases[view] ?? view]?.();
}

export function scenarioPinResults(pin: Pin): Results | undefined {
  if (pin.kind === "view") return scenarioViewResults(pin.view);
  return { "1": result("frequenciaMensal") };
}

type Part = ChatUIMessage["parts"][number];

function exchange(entry: Exchange): ChatUIMessage[] {
  const parts: Part[] = [
    { type: "text", text: entry.text, state: "done" },
    ...entry.reads.map((read): Part => ({
      type: "data-catalog",
      id: read.id,
      data: { title: read.title, result: result(read.result) },
    })),
    { type: "data-blocks", data: { blocks: entry.blocks } },
  ];
  return [
    { id: entry.questionId, role: "user", parts: [{ type: "text", text: entry.question }] },
    { id: entry.answerId, role: "assistant", parts },
  ];
}

/** The results behind the dense scenario's pinned answer: the reads of the first dense answer. */
export function denseAnswerResults(): Results {
  const [first] = DATA.conversations.dense;
  return Object.fromEntries((first?.reads ?? []).map((read) => [read.id, result(read.result)]));
}

/** Three dense answers: 24 months on two axes, 20 stages, 50 classes with long teacher names. */
export function denseConversation(): ChatUIMessage[] {
  return DATA.conversations.dense.flatMap((entry) => exchange(entry));
}

/** The partial case: students counted, attendance and grades not yet recorded this semester. */
export function sparseConversation(): ChatUIMessage[] {
  return DATA.conversations.sparse.flatMap((entry) => exchange(entry));
}
