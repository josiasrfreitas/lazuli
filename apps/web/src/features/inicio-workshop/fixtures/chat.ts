import type { Block, CatalogResult, ResultColumn, Results, Row } from "../blocks/spec";
import type { ChatScenario, Profile } from "../model";
import { NEEDS_REVENUE, profileCan } from "../model";
import * as data from "./results";

/*
 * Scripted conversations for each chat scenario. An answer is text followed by blocks; a block
 * part carries the specification the model would emit and the results the interface would hold.
 * No model is called: the prototype plays these scripts.
 */

export type AnswerPart =
  | { kind: "text"; text: string }
  | { kind: "blocks"; trace: string; blocks: Block[]; results: Results }
  | { kind: "refusal"; dataName: string }
  | { kind: "no-metric"; nearby: string[] }
  | { kind: "invalid"; message: string };

export type Turn = { id: string; question: string; answer: AnswerPart[] };

export type ChatScript = {
  turns: Turn[];
  /** Share of the weekly allowance used after the script. */
  usage: number;
  /** The last answer is still arriving: it stops mid-way, with Stop shown. */
  streaming: boolean;
  limitReached: boolean;
};

function ok(source: { columns: ResultColumn[]; rows: Row[] }): CatalogResult {
  return { status: "ok", columns: source.columns, rows: source.rows, period: "2026" };
}

const cashflowAnswer: AnswerPart[] = [
  {
    kind: "text",
    text: "Em 2026 a escola cobrou R$ 1,24 milhão e recebeu R$ 1,15 milhão até hoje. O recebido acompanha o cobrado mês a mês; a distância maior é dezembro, porque o mês ainda está correndo e a maior parte vence depois do dia 10.",
  },
  {
    kind: "blocks",
    trace: "Consultei cobranças e recebimentos por mês (2026)",
    blocks: [
      {
        type: "stat",
        result: "caixa",
        label: "Recebido em 2026",
        column: "recebido",
        aggregate: "sum",
        comparison: { result: "caixa", column: "cobrado", aggregate: "sum", label: "do cobrado" },
      },
      {
        type: "chart",
        result: "caixa",
        title: "Cobrado e recebido por mês",
        category: "mes",
        series: [
          { column: "cobrado", mark: "bar", label: "Cobrado" },
          { column: "recebido", mark: "line", label: "Recebido" },
        ],
      },
      {
        type: "table",
        result: "caixa",
        title: "Valores por mês",
        columns: ["mes", "cobrado", "recebido", "saldo"],
      },
    ],
    results: { caixa: ok(data.cashflow) },
  },
];

const exitsAnswer: AnswerPart[] = [
  {
    kind: "text",
    text: "A última virada teve a menor taxa de saída dos dois últimos anos: 16 saídas numa base de 236 alunos, 6,8%. A média das cinco viradas é 8,7%. Alunos sem confirmação de continuidade não entram como saída.",
  },
  {
    kind: "blocks",
    trace: "Consultei saídas da escola por virada (5 viradas)",
    blocks: [
      {
        type: "stat",
        result: "saidas",
        label: "Taxa de saída em 2026.1 → 2026.2",
        column: "taxa",
        aggregate: "last",
        comparison: {
          result: "saidas",
          column: "taxa",
          aggregate: "mean",
          label: "média das viradas",
        },
      },
      {
        type: "chart",
        result: "saidas",
        title: "Saídas e taxa por virada",
        category: "virada",
        series: [
          { column: "saidas", mark: "bar", label: "Saídas" },
          { column: "taxa", mark: "line", axis: "right", label: "Taxa de saída" },
        ],
      },
      {
        type: "table",
        result: "saidas",
        title: "Valores por virada",
        columns: ["virada", "base", "saidas", "taxa"],
      },
    ],
    results: { saidas: ok(data.exits) },
  },
];

const enrolmentAnswer: AnswerPart[] = [
  {
    kind: "text",
    text: "Foram 144 matrículas em 2026. Os picos são fevereiro e julho, no começo de cada semestre; entre um e outro a entrada fica entre 4 e 12 por mês.",
  },
  {
    kind: "blocks",
    trace: "Consultei matrículas por mês (2026)",
    blocks: [
      {
        type: "stat",
        result: "matriculas",
        label: "Matrículas em 2026",
        column: "matriculas",
        aggregate: "sum",
      },
      {
        type: "chart",
        result: "matriculas",
        title: "Matrículas por mês",
        category: "mes",
        series: [{ column: "matriculas", mark: "bar", label: "Matrículas" }],
      },
    ],
    results: { matriculas: ok(data.enrolments) },
  },
];

const originAnswer: AnswerPart[] = [
  {
    kind: "text",
    text: "Indicação é a origem que mais converte: metade dos 48 leads de indicação já entrou em turma. Instagram traz mais leads (71), mas converte 26,8%.",
  },
  {
    kind: "blocks",
    trace: "Consultei conversão em matrícula por origem (leads de 2026)",
    blocks: [
      {
        type: "chart",
        result: "origens",
        title: "Leads e conversão por origem",
        category: "origem",
        series: [
          { column: "leads", mark: "bar", label: "Leads" },
          { column: "taxa", mark: "line", axis: "right", label: "Conversão" },
        ],
      },
      {
        type: "table",
        result: "origens",
        title: "Valores por origem",
        columns: ["origem", "leads", "matriculas", "taxa"],
        sortBy: { column: "taxa", direction: "desc" },
      },
    ],
    results: { origens: ok(data.originConversion) },
  },
];

const ORIGIN_QUESTION = "Quais origens de lead mais viraram matrícula este ano?";
const ENROLMENT_QUESTION = "Quantas matrículas tivemos por mês neste ano?";
const CASH_QUESTION = "Como estão as cobranças e os recebimentos por mês neste ano?";
const EXITS_QUESTION = "Como evoluíram as saídas da escola nas últimas viradas?";

/** The main answer of a profile: finance for whoever sees revenue totals, exits otherwise. */
function mainTurn(profile: Profile): Turn {
  return profileCan(profile, NEEDS_REVENUE)
    ? { id: "t1", question: CASH_QUESTION, answer: cashflowAnswer }
    : { id: "t1", question: EXITS_QUESTION, answer: exitsAnswer };
}

const refusalTurn: Turn = {
  id: "t-recusa",
  question: "Quanto a escola faturou por mês neste ano?",
  answer: [{ kind: "refusal", dataName: "aos totais de faturamento da escola" }],
};

const noMetricTurn: Turn = {
  id: "t-sem-metrica",
  question: "Quanto gastamos com fornecedores em novembro?",
  answer: [{ kind: "no-metric", nearby: [ENROLMENT_QUESTION, EXITS_QUESTION] }],
};

const invalidTurn: Turn = {
  id: "t-invalida",
  question: "Compare as matrículas de 2019 com as deste ano.",
  answer: [
    {
      kind: "invalid",
      message:
        "Os registros de matrícula começam em janeiro de 2023; 2019 está fora do período disponível.",
    },
  ],
};

const USAGE: Record<ChatScenario, number> = {
  vazio: 0.18,
  respondendo: 0.41,
  resposta: 0.44,
  recusa: 0.31,
  "sem-metrica": 0.31,
  invalida: 0.31,
  limite: 1,
};

/** Administração and Dev see everything, so the refusal is shown as Coordenação would see it. */
export function refusalProfile(profile: Profile): Profile {
  return profileCan(profile, NEEDS_REVENUE) ? "coordenacao" : profile;
}

export function scriptFor(input: { scenario: ChatScenario; profile: Profile }): ChatScript {
  const base = { usage: USAGE[input.scenario], streaming: false, limitReached: false };
  switch (input.scenario) {
    case "vazio": {
      return { ...base, turns: [] };
    }
    case "respondendo": {
      return { ...base, turns: [mainTurn(input.profile)], streaming: true };
    }
    case "resposta": {
      return { ...base, turns: [mainTurn(input.profile)] };
    }
    case "recusa": {
      return { ...base, turns: [refusalTurn] };
    }
    case "sem-metrica": {
      return { ...base, turns: [noMetricTurn] };
    }
    case "invalida": {
      return { ...base, turns: [invalidTurn] };
    }
    case "limite": {
      return { ...base, turns: [mainTurn(input.profile)], limitReached: true };
    }
  }
}

/** Starting questions, by what the profile may ask about. */
export function suggestionsFor(profile: Profile): { module: string; question: string }[] {
  const finance = profileCan(profile, NEEDS_REVENUE);
  return [
    ...(finance ? [{ module: "Financeiro", question: CASH_QUESTION }] : []),
    { module: "Pedagógico", question: EXITS_QUESTION },
    { module: "Comercial", question: ORIGIN_QUESTION },
    { module: "Comercial", question: ENROLMENT_QUESTION },
  ];
}

export const MODELS = [
  { id: "gpt-6-luna", multiplier: 1, usd: "US$ 0,10 · US$ 0,50 por 1M tokens" },
  { id: "gpt-6.1-terra", multiplier: 10, usd: "US$ 1,00 · US$ 5,00 por 1M tokens" },
  { id: "gpt-6.2-sol", multiplier: 20, usd: "US$ 2,00 · US$ 10,00 por 1M tokens" },
] as const;

/** The scripted answer to a question typed or chosen in the prototype. */
export function answerFor(input: { question: string; profile: Profile }): Turn {
  const finance = profileCan(input.profile, NEEDS_REVENUE);
  const known: Record<string, Turn> = {
    [CASH_QUESTION]: finance
      ? { id: "t1", question: CASH_QUESTION, answer: cashflowAnswer }
      : { ...refusalTurn, question: CASH_QUESTION },
    [EXITS_QUESTION]: { id: "t1", question: EXITS_QUESTION, answer: exitsAnswer },
    [refusalTurn.question]: finance
      ? { id: "t1", question: refusalTurn.question, answer: cashflowAnswer }
      : refusalTurn,
    [ORIGIN_QUESTION]: { id: "t1", question: ORIGIN_QUESTION, answer: originAnswer },
    [ENROLMENT_QUESTION]: { id: "t1", question: ENROLMENT_QUESTION, answer: enrolmentAnswer },
    [noMetricTurn.question]: noMetricTurn,
    [invalidTurn.question]: invalidTurn,
  };
  return known[input.question] ?? { ...mainTurn(input.profile), question: input.question };
}
