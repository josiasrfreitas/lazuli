import type { AssistantEngine } from "../../../web/src/features/assistant/engine";
import { assertAccepted } from "../../../web/test/support/recorded-assistant/accepted";
import { recordedResults } from "../../../web/test/support/recorded-assistant/results";

type ResultWindow = Awaited<ReturnType<AssistantEngine["read"]>>;
type Column = ResultWindow["columns"][number];
type Row = ResultWindow["rows"][number];
type Cell = Row[string];
type AnswerEvent =
  ReturnType<AssistantEngine["answer"]> extends AsyncIterable<infer Event> ? Event : never;

/*
 * Invented answers and results for the Lápis stories. Nobody here exists, and no number comes from
 * a school. A question picks its answer by the first word that it contains.
 */

const FIRST = [
  "Ana",
  "Bruno",
  "Clara",
  "Davi",
  "Elisa",
  "Fábio",
  "Gabriela",
  "Heitor",
  "Íris",
  "João",
  "Lara",
];
const MIDDLE = [
  "Carolina de Albuquerque",
  "Henrique dos Santos",
  "Beatriz Cavalcante",
  "Augusto de Vasconcelos",
  "Maria Figueiredo",
];
const LAST = ["Exemplo", "Modelo", "Fictícia", "Amostra", "Ensaio", "Rascunho", "Esboço"];
const FIRST_STAGE = "Essentials 1";
const LAST_STAGE = "Conversation Upper";
const STAGES = [FIRST_STAGE, "Connect 2", "Magic Way - Yellow Book", LAST_STAGE];
const DAYS = ["segunda e quarta", "terça e quinta", "sexta", "segunda, quarta e sexta"];
const HOURS = ["08:00", "14:30", "16:00", "18:30", "19:45"];

function at<T>(list: readonly T[], index: number): T {
  return list[index % list.length] as T;
}

function person(index: number): string {
  return `${at(FIRST, index)} ${at(MIDDLE, index * 2 + 1)} ${at(LAST, index)}`;
}

function day(index: number): string {
  return `2026-11-${String((index % CYCLE.day) + 1).padStart(2, "0")}`;
}

type Table = { columns: Column[]; rows: Row[]; totals?: Row };

/** After how many rows each invented value comes again. */
const CYCLE = {
  day: 28,
  teacher: 7,
  students: 9,
  seats: 6,
  group: 12,
  partly: 4,
  owed: 900,
} as const;
const SMALLEST = { students: 4, owed: 206.25, step: 137 } as const;

const ROWS = 47;
const indexes = Array.from({ length: ROWS }, (_row, index) => index);

const classes: Table = {
  columns: [
    { name: "turma", type: "text", label: "Turma" },
    { name: "estagio", type: "text", label: "Estágio" },
    { name: "dias_da_turma", type: "text", label: "Dias e horário" },
    { name: "professor", type: "text", label: "Professor" },
    { name: "alunos", type: "number", label: "Alunos" },
    { name: "vagas", type: "number", label: "Vagas" },
  ],
  rows: indexes.map((index) => ({
    turma: `Turma Exemplo ${String(index + 1).padStart(2, "0")}`,
    estagio: at(STAGES, index),
    dias_da_turma: `${at(DAYS, index)}, ${at(HOURS, index)}`,
    professor: person(index % CYCLE.teacher),
    alunos: SMALLEST.students + (index % CYCLE.students),
    vagas: index % CYCLE.seats,
  })),
};

const debts: Table = {
  columns: [
    { name: "aluno", type: "text", label: "Aluno" },
    { name: "responsavel", type: "text", label: "Responsável" },
    { name: "turma", type: "text", label: "Turma" },
    { name: "estagio", type: "text", label: "Estágio" },
    { name: "vencimento", type: "date", label: "Vencimento" },
    { name: "dias_atraso", type: "number", label: "Dias de atraso" },
    {
      name: "situacao",
      type: "text",
      label: "Situação",
      values: { OVERDUE: "Vencida", PARTIAL: "Paga em parte" },
    },
    { name: "saldo_reais", type: "number", unit: "reais", label: "Saldo devedor" },
  ],
  rows: [
    // Two people who would read the same once their middle names are gone.
    ["Ana Carolina Prado Exemplo", "Ana Luiza Prado Exemplo"],
    ["Ana Beatriz Rocha Exemplo", "Marcos Rocha Exemplo"],
    ...indexes.slice(2).map((index) => [person(index), person(index + STAGES.length)]),
  ].map(([aluno, responsavel], index) => ({
    aluno: aluno ?? "",
    responsavel: responsavel ?? "",
    turma: `Turma Exemplo ${String((index % CYCLE.group) + 1).padStart(2, "0")}`,
    estagio: at(STAGES, index),
    vencimento: day(index),
    dias_atraso: ROWS - index,
    situacao: index % CYCLE.partly === 0 ? "PARTIAL" : "OVERDUE",
    saldo_reais: SMALLEST.owed + ((index * SMALLEST.step) % CYCLE.owed),
  })),
};

const stages: Table = {
  columns: [
    { name: "estagio", type: "text", label: "Estágio" },
    { name: "alunos", type: "number", label: "Alunos" },
    { name: "recebido_reais", type: "number", unit: "reais", label: "Recebido no mês" },
  ],
  rows: [
    { estagio: FIRST_STAGE, alunos: 29, recebido_reais: 8120 },
    { estagio: "Connect 1", alunos: 26, recebido_reais: 7410.5 },
    { estagio: "Connect 2", alunos: 23, recebido_reais: 6325 },
    { estagio: "Connect 3", alunos: 17, recebido_reais: 4930 },
    { estagio: "Magic Way - Yellow Book", alunos: 18, recebido_reais: 4710.25 },
    { estagio: LAST_STAGE, alunos: 9, recebido_reais: 2850 },
  ],
};

const revenue: Table = {
  columns: [
    { name: "mes", type: "text", unit: "month", label: "Mês" },
    { name: "recebido_reais", type: "number", unit: "reais", label: "Recebido" },
  ],
  rows: [
    { mes: "2026-06", recebido_reais: 37_240 },
    { mes: "2026-07", recebido_reais: 38_910 },
    { mes: "2026-08", recebido_reais: 41_300 },
    { mes: "2026-09", recebido_reais: 41_950 },
    { mes: "2026-10", recebido_reais: 43_820 },
    { mes: "2026-11", recebido_reais: 42_600 },
    { mes: "2026-12", recebido_reais: 31_495 },
  ],
};

const YEARS = ["2024", "2025"] as const;
const LAST_QUARTER = 4;
/** Two whole years, invented: the months above, over and over, under new dates. */
const years: Table = {
  columns: revenue.columns,
  rows: YEARS.flatMap((year) =>
    Array.from({ length: 12 }, (_row, index) => ({
      ...at(revenue.rows, index),
      mes: `${year}-${String(index + 1).padStart(2, "0")}`,
    })),
  ),
};
const MAKEUPS = "Reposições a marcar";
const quarter: Table = { columns: revenue.columns, rows: revenue.rows.slice(LAST_QUARTER) };

/** How many students come at each hour of the week. */
const schedule: Table = recordedResults.get("students_by_slot") ?? { columns: [], rows: [] };

const makeups: Table = {
  columns: [
    { name: "estagio", type: "text", label: "Estágio" },
    { name: "reposicoes", type: "number", label: "Reposições" },
    { name: "proxima", type: "date", label: "Próxima" },
  ],
  rows: [
    { estagio: FIRST_STAGE, reposicoes: 6, proxima: "2026-12-18" },
    { estagio: "Connect 2", reposicoes: 4, proxima: "2026-12-19" },
    { estagio: LAST_STAGE, reposicoes: 1, proxima: "2027-02-03" },
  ],
};

const tables: ReadonlyMap<string, Table> = new Map(
  Object.entries({ classes, debts, stages, makeups, revenue, years, quarter, schedule }),
);

type Part = Extract<AnswerEvent, { type: "part" }>["part"];
type TablePart = Extract<Part, { type: "table" }>;

function table(
  result: string,
  { title, style = null }: { title: string; style?: TablePart["style"] },
): TablePart {
  const columns = tables.get(result)?.columns.map((column) => column.name) ?? [];
  return { type: "table", result, columns, title, width: "full", style };
}

const plain = {
  sort: null,
  rows: null,
  totals: [],
  bars: [],
  emphasis: null,
  groupBy: null,
  density: "normal",
} satisfies TablePart["style"];

const totalled: TablePart = {
  ...table("stages", {
    title: "Alunos e recebido por estágio",
    style: {
      ...plain,
      sort: { column: "recebido_reais", direction: "desc" },
      bars: ["recebido_reais"],
      totals: ["alunos", "recebido_reais"],
      emphasis: "recebido_reais",
    },
  }),
  totalValues: { alunos: 122, recebido_reais: 34_345.75 },
};

const summary: Part = {
  type: "numbers",
  width: "full",
  items: [
    {
      result: "now",
      column: "ativos",
      label: "Alunos ativos",
      value: 232,
      unit: "people",
      compare: { result: "then", column: "ativos", label: "Novembro", value: 221, unit: "people" },
      difference: 11,
    },
    {
      result: "now",
      column: "recebido_reais",
      label: "Recebido em dezembro",
      value: 31_495,
      unit: "reais",
      compare: {
        result: "then",
        column: "recebido_reais",
        label: "Mesmos dias de novembro",
        value: 38_410,
        unit: "reais",
      },
      difference: -6915,
    },
    {
      result: "now",
      column: "turmas",
      label: "Turmas abertas",
      value: 24,
      unit: "count",
      compare: null,
      difference: null,
    },
  ],
};

type ChartPart = Extract<Part, { type: "chart" }>;

function chart(
  result: string,
  axes: Pick<ChartPart, "title" | "form" | "x" | "y"> & { split?: string },
): ChartPart {
  return { type: "chart", width: "full", extra: [], split: null, style: null, result, ...axes };
}

const monthly = { title: "Recebido por mês", ["x"]: "mes", ["y"]: "recebido_reais" };

const FORMATTED = `## Como está dezembro

Há **232 alunos ativos**, 11 a mais que em novembro. O recebido está *abaixo* do mesmo ponto do mês passado, quase todo por causa de parcelas que vencem depois do dia 20.

### O que merece atenção

- **Essentials 1** concentra um quarto do recebido.
- Três estágios ainda têm reposição para marcar:
  - Essentials 1 e Connect 2, nesta semana
  - Conversation Upper, só em fevereiro
- Nenhuma turma está acima da lotação.

> O recebido conta pagamentos pela data em que entraram, antes das taxas.

| Semana | Vence | Parcelas |
| --- | --- | --- |
| 14 a 20 | R$ 9.870,00 | 31 |
| 21 a 27 | R$ 18.240,00 | 58 |
`;

const answers: readonly { when: string; parts: readonly (Part | string)[] }[] = [
  {
    when: "dezembro",
    parts: [FORMATTED, summary, totalled, "Quer ver quem ainda não pagou?"],
  },
  {
    when: "resumo",
    parts: [FORMATTED],
  },
  {
    when: "barras e linha",
    parts: [chart("revenue", { ...monthly, form: "combo" })],
  },
  {
    when: "trimestre",
    parts: ["O trimestre, mês a mês:", chart("quarter", { ...monthly, form: "bar" })],
  },
  {
    when: "dois anos",
    parts: ["Os dois últimos anos, mês a mês:", chart("years", { ...monthly, form: "bar" })],
  },
  {
    when: "tudo junto",
    parts: [
      "O recebido cresceu até outubro. Três estágios têm reposição a marcar, a primeira **nesta semana**.",
      chart("revenue", { ...monthly, form: "bar" }),
      table("makeups", { title: MAKEUPS }),
    ],
  },
  {
    when: "por mês",
    parts: [
      "O recebido cresceu até outubro. Dezembro ainda está em andamento.",
      chart("revenue", { ...monthly, form: "bar" }),
    ],
  },
  {
    when: "horários",
    parts: [
      "O fim da tarde concentra a escola, sobretudo às **18:30**.",
      chart("schedule", {
        title: "Alunos por dia e horário",
        form: "heatmap",
        ["x"]: "hora",
        ["y"]: "alunos",
        split: "dia",
      }),
    ],
  },
  {
    when: "agrupe",
    parts: [
      table("classes", {
        title: "Turmas por estágio",
        style: {
          ...plain,
          groupBy: "estagio",
          density: "compact",
        },
      }),
    ],
  },
  {
    when: "lado",
    parts: [
      { ...table("makeups", { title: MAKEUPS }), width: "half" },
      { ...totalled, width: "half" },
    ],
  },
  {
    when: "reposições",
    parts: ["Três estágios têm reposição a marcar.", table("makeups", { title: MAKEUPS })],
  },
  { when: "barras", parts: ["O recebido do mês, por estágio:", totalled] },
  {
    when: "primeiras",
    parts: [
      table("debts", { title: "Maiores atrasos", style: { ...plain, rows: 5, emphasis: "aluno" } }),
    ],
  },
  {
    when: "atrasadas",
    parts: [
      "São **47 parcelas** em atraso. As mais antigas vêm primeiro.",
      table("debts", { title: "Parcelas em atraso" }),
      "Posso separar por responsável, se ajudar.",
    ],
  },
  {
    when: "turmas",
    parts: [
      "São **47 turmas** abertas neste semestre.",
      table("classes", { title: "Turmas abertas" }),
    ],
  },
];

function compare(left: Cell | undefined, right: Cell | undefined): number {
  if (typeof left === "number" && typeof right === "number") return left - right;
  return String(left).localeCompare(String(right), "pt-BR");
}

function* eventsOf(question: string): Generator<AnswerEvent> {
  const asked = question.toLocaleLowerCase("pt-BR");
  const parts = answers.find((answer) => asked.includes(answer.when))?.parts ?? [];
  for (const [position, part] of parts.entries())
    yield typeof part === "string"
      ? { type: "text", position, delta: part }
      : { type: "part", position, part };
  yield { type: "done" };
}

/** Answers at once, from the tables above, sorting and cutting windows as the server does. */
export const storyEngine: AssistantEngine = {
  async *answer({ question }) {
    await Promise.resolve();
    yield* eventsOf(question);
  },
  read(request): Promise<ResultWindow> {
    assertAccepted(request);
    const { result, columns, offset, limit, sort } = request;
    const found = tables.get(result);
    if (!found) return Promise.reject(new Error("Unknown result."));
    const sign = sort?.direction === "desc" ? -1 : 1;
    const rows = sort
      ? found.rows.toSorted((one, two) => sign * compare(one[sort.column], two[sort.column]))
      : found.rows;
    return Promise.resolve({
      name: result,
      columns: found.columns.filter((column) => columns.includes(column.name)),
      rows: rows.slice(offset, offset + limit),
      total: rows.length,
      filters: {},
      cut: false,
    });
  },
};
