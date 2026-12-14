import type { Capability } from "~/lib/access";

import { formatValue } from "../blocks/format";
import {
  statValue,
  type Block,
  type CatalogResult,
  type ResultColumn,
  type Results,
  type Row,
} from "../blocks/spec";
import {
  NEEDS_CONTRACTS,
  NEEDS_FINANCE_PAIR,
  NEEDS_REVENUE,
  profileCan,
  type Module,
  type Period,
  type Profile,
} from "../model";
import * as data from "./results";

/*
 * The fixed views: each is a block specification over one or two trusted reads, gated by the
 * capabilities of the read it mirrors (the inventory's proposal of eleven views, plus two that only
 * the Analytics page shows). A profile that lacks a view's capability never receives it.
 */

type Source = { columns: ResultColumn[]; rows: Row[] };

export type FixedView = {
  id: string;
  module: Module;
  /** Inventory code of the read it mirrors, shown to Dev only. */
  code: string;
  title: string;
  /** One line on what is counted, under the title. */
  caption: string;
  requires: readonly Capability[];
  /** Monthly series follow the period control; semester turns and today's position do not. */
  periodic: boolean;
  /** Whether the Início without chat shows it (the other two live only in Analytics). */
  home: boolean;
  blocks: Block[];
  sources: Readonly<Record<string, Source>>;
};

const SEMESTER_MONTHS = 6;
const QUARTER_MONTHS = 3;
const PERIOD_ROWS: Record<Period, number | null> = {
  ano: null,
  semestre: SEMESTER_MONTHS,
  trimestre: QUARTER_MONTHS,
};

export const VIEWS: FixedView[] = [
  {
    id: "recebimentos",
    module: "financeiro",
    code: "I1 · F6",
    title: "Cobranças e recebimentos",
    caption: "Cobrado por vencimento e recebido por pagamento. Não desconta despesas.",
    requires: NEEDS_REVENUE,
    periodic: true,
    home: true,
    blocks: [
      {
        type: "stat",
        result: "caixa",
        label: "Recebido no período",
        column: "recebido",
        aggregate: "sum",
      },
      {
        type: "stat",
        result: "caixa",
        label: "Cobrado no período",
        column: "cobrado",
        aggregate: "sum",
      },
      {
        type: "chart",
        result: "caixa",
        category: "mes",
        series: [
          { column: "cobrado", mark: "bar", label: "Cobrado" },
          { column: "recebido", mark: "line", label: "Recebido" },
        ],
      },
    ],
    sources: { caixa: data.cashflow },
  },
  {
    id: "vencido",
    module: "financeiro",
    code: "F3 · F10",
    title: "Saldo vencido e tempo de atraso",
    caption: "Posição de hoje, todos os anos, por antiguidade da parcela mais antiga.",
    requires: NEEDS_FINANCE_PAIR,
    periodic: false,
    home: true,
    blocks: [
      {
        type: "stat",
        result: "atraso",
        label: "Saldo vencido hoje",
        column: "saldo",
        aggregate: "sum",
      },
      {
        type: "stat",
        result: "atraso",
        label: "Contratos em atraso",
        column: "contratos",
        aggregate: "sum",
      },
      {
        type: "chart",
        result: "atraso",
        category: "faixa",
        series: [{ column: "saldo", mark: "bar", label: "Saldo vencido" }],
      },
    ],
    sources: { atraso: data.overdue },
  },
  {
    id: "liquidacao",
    module: "financeiro",
    code: "F4",
    title: "Liquidação até hoje",
    caption: "Valor liquidado sobre o que venceu até hoje no ano; cobranças futuras ficam fora.",
    requires: NEEDS_REVENUE,
    periodic: true,
    home: true,
    blocks: [
      {
        type: "stat",
        result: "liquidacao",
        label: "Liquidação",
        column: "liquidacao",
        aggregate: "last",
        comparison: {
          result: "liquidacao",
          column: "liquidacao",
          aggregate: "first",
          label: "taxa do início do período",
        },
      },
      {
        type: "chart",
        result: "liquidacao",
        category: "mes",
        series: [{ column: "liquidacao", mark: "area", label: "Liquidação" }],
      },
    ],
    sources: { liquidacao: data.settlement },
  },
  {
    id: "saldo-receber",
    module: "financeiro",
    code: "F5",
    title: "Saldo a receber por mês",
    caption: "Em que meses ainda há dinheiro a entrar, pelo vencimento.",
    requires: NEEDS_REVENUE,
    periodic: false,
    home: true,
    blocks: [
      {
        type: "stat",
        result: "aberto",
        label: "A receber nos próximos meses",
        column: "saldo",
        aggregate: "sum",
      },
      {
        type: "chart",
        result: "aberto",
        category: "mes",
        series: [{ column: "saldo", mark: "bar", label: "Saldo a receber" }],
      },
    ],
    sources: { aberto: data.receivable },
  },
  {
    id: "saidas",
    module: "pedagogico",
    code: "G1–G3",
    title: "Saídas da escola por virada",
    caption: "Saídas registradas sobre a base de origem; sem confirmação não conta como saída.",
    requires: [],
    periodic: false,
    home: true,
    blocks: [
      {
        type: "stat",
        result: "saidas",
        label: "Taxa de saída na última virada",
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
        category: "virada",
        series: [
          { column: "saidas", mark: "bar", label: "Saídas" },
          { column: "taxa", mark: "line", axis: "right", label: "Taxa de saída" },
        ],
      },
    ],
    sources: { saidas: data.exits },
  },
  {
    id: "renovacao",
    module: "pedagogico",
    code: "G4",
    title: "Quem renovou o contrato",
    caption: "Alunos que renovaram sobre os que tinham vencimento, até hoje.",
    requires: NEEDS_CONTRACTS,
    periodic: false,
    home: true,
    blocks: [
      {
        type: "stat",
        result: "renovacao",
        label: "Renovação na virada atual",
        column: "taxa",
        aggregate: "last",
        comparison: {
          result: "renovacao",
          column: "taxa",
          aggregate: "mean",
          label: "média das viradas",
        },
      },
      {
        type: "chart",
        result: "renovacao",
        category: "virada",
        series: [
          { column: "venceram", mark: "bar", label: "Venceram" },
          { column: "renovaram", mark: "bar", label: "Renovaram" },
        ],
      },
    ],
    sources: { renovacao: data.renewals },
  },
  {
    id: "fila",
    module: "pedagogico",
    code: "G11 · G12",
    title: "Fila por estágio e entradas em PPT",
    caption: "Quem aguarda turma regular hoje e quem entrou em PPT no semestre.",
    requires: [],
    periodic: false,
    home: true,
    blocks: [
      { type: "stat", result: "fila", label: "Aguardando turma", column: "fila", aggregate: "sum" },
      {
        type: "chart",
        result: "fila",
        category: "estagio",
        series: [
          { column: "fila", mark: "bar", label: "Aguardando" },
          { column: "ppt", mark: "bar", label: "Entradas em PPT" },
        ],
      },
    ],
    sources: { fila: data.queue },
  },
  {
    id: "faixa-etaria",
    module: "pedagogico",
    code: "I2",
    title: "Alunos por faixa etária",
    caption: "Alunos ativos hoje.",
    requires: [],
    periodic: false,
    home: true,
    blocks: [
      {
        type: "stat",
        result: "idades",
        label: "Alunos ativos",
        column: "alunos",
        aggregate: "sum",
      },
      {
        type: "chart",
        result: "idades",
        category: "faixa",
        series: [{ column: "alunos", mark: "bar", label: "Alunos" }],
      },
    ],
    sources: { idades: data.ages },
  },
  {
    id: "indicadores",
    module: "pedagogico",
    code: "G6",
    title: "Score e frequência por grupo",
    caption: "Média de score e presença confirmada por grupo de alunos.",
    requires: [],
    periodic: false,
    home: false,
    blocks: [
      {
        type: "chart",
        result: "indicadores",
        category: "grupo",
        series: [
          { column: "score", mark: "bar", label: "Score médio" },
          { column: "frequencia", mark: "line", axis: "right", label: "Frequência" },
        ],
      },
      { type: "table", result: "indicadores", columns: ["grupo", "score", "frequencia"] },
    ],
    sources: { indicadores: data.indicatorsByAge },
  },
  {
    id: "matriculas",
    module: "comercial",
    code: "C2",
    title: "Matrículas por mês",
    caption: "Entradas em turma de leads de qualquer safra.",
    requires: [],
    periodic: true,
    home: true,
    blocks: [
      {
        type: "stat",
        result: "matriculas",
        label: "Matrículas no período",
        column: "matriculas",
        aggregate: "sum",
      },
      {
        type: "chart",
        result: "matriculas",
        category: "mes",
        series: [{ column: "matriculas", mark: "bar", label: "Matrículas" }],
      },
    ],
    sources: { matriculas: data.enrolments },
  },
  {
    id: "conversao-origem",
    module: "comercial",
    code: "C1",
    title: "Conversão em matrícula por origem",
    caption: "Leads cadastrados no ano e quantos já entraram em turma.",
    requires: [],
    periodic: false,
    home: true,
    blocks: [
      {
        type: "chart",
        result: "origens",
        category: "origem",
        series: [
          { column: "leads", mark: "bar", label: "Leads" },
          { column: "taxa", mark: "line", axis: "right", label: "Conversão" },
        ],
      },
      {
        type: "table",
        result: "origens",
        columns: ["origem", "leads", "matriculas", "taxa"],
        sortBy: { column: "taxa", direction: "desc" },
      },
    ],
    sources: { origens: data.originConversion },
  },
  {
    id: "conversao-mes",
    module: "comercial",
    code: "I3",
    title: "Conversão do mês",
    caption: "Leads cadastrados no mês com aluno vinculado.",
    requires: [],
    periodic: true,
    home: true,
    blocks: [
      {
        type: "stat",
        result: "conversao",
        label: "Conversão no último mês",
        column: "taxa",
        aggregate: "last",
      },
      {
        type: "chart",
        result: "conversao",
        category: "mes",
        series: [
          { column: "leads", mark: "bar", label: "Leads" },
          { column: "taxa", mark: "line", axis: "right", label: "Conversão" },
        ],
      },
    ],
    sources: { conversao: data.monthConversion },
  },
  {
    id: "contratos-fechados",
    module: "comercial",
    code: "C3–C7",
    title: "Contratos fechados por mês",
    caption: "Quantidade e volume contratado por mês de fechamento, inclui renovações.",
    requires: NEEDS_REVENUE,
    periodic: true,
    home: false,
    blocks: [
      {
        type: "stat",
        result: "fechamentos",
        label: "Contratos fechados",
        column: "contratos",
        aggregate: "sum",
      },
      {
        type: "stat",
        result: "fechamentos",
        label: "Volume contratado",
        column: "volume",
        aggregate: "sum",
      },
      {
        type: "chart",
        result: "fechamentos",
        category: "mes",
        series: [
          { column: "volume", mark: "bar", label: "Volume contratado" },
          { column: "contratos", mark: "line", axis: "right", label: "Contratos" },
        ],
      },
    ],
    sources: { fechamentos: data.closings },
  },
];

/** The views of a profile, in the order its Início shows them: its own area first. */
export function viewsFor(input: {
  profile: Profile;
  home?: boolean;
  module?: Module;
}): FixedView[] {
  const allowed = VIEWS.filter(
    (view) =>
      profileCan(input.profile, view.requires) &&
      (input.home !== true || view.home) &&
      (input.module === undefined || view.module === input.module),
  );
  return allowed;
}

/** The results a view's blocks read, cut to the period when the view follows it. */
export function viewResults(input: {
  view: FixedView;
  period: Period;
  byTeacher?: boolean;
}): Results {
  const keep = input.view.periodic ? PERIOD_ROWS[input.period] : null;
  const entries = Object.entries(input.view.sources).map(
    ([id, source]): [string, CatalogResult] => {
      const chosen =
        input.byTeacher === true && input.view.id === "indicadores"
          ? data.indicatorsByTeacher
          : source;
      return [
        id,
        {
          status: "ok",
          columns: chosen.columns,
          rows: keep === null ? chosen.rows : chosen.rows.slice(-keep),
          period: input.view.periodic ? input.period : "posição de hoje",
        },
      ];
    },
  );
  return Object.fromEntries(entries);
}

export const MODULE_LABEL: Record<Module, string> = {
  pedagogico: "Pedagógico",
  financeiro: "Financeiro",
  comercial: "Comercial",
};

export const PERIOD_LABEL: Record<Period, string> = {
  ano: "Este ano",
  semestre: "Últimos 6 meses",
  trimestre: "Últimos 3 meses",
};

/** The first number of a view, as its line in a list shows it. */
export function headline(input: {
  view: FixedView;
  period: Period;
}): { label: string; text: string } | null {
  const stat = input.view.blocks.find((block) => block.type === "stat");
  if (stat === undefined) return null;
  const result = viewResults(input)[stat.result];
  if (result?.status !== "ok") return null;
  const value = statValue({ rows: result.rows, column: stat.column, aggregate: stat.aggregate });
  const type = result.columns.find((column) => column.name === stat.column)?.type ?? "number";
  return { label: stat.label, text: value === null ? "—" : formatValue({ value, type }) };
}
