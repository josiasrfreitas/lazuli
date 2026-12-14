import copyPt from "../../i18n/pt";
import { formatMessage } from "../../i18n/format-message";
import type { ChartSize } from "../catalog-blocks/block-chart";
import type { Block } from "../catalog-blocks/spec";

/*
 * The fixed views of the Analytics page (issue #365, alternative A): each is a block specification
 * over one or two trusted read-catalog items. The page never decides permission: a view is offered
 * only when `catalog.list` says the person may run every item it reads, and a refusal at run time
 * is still drawn in place. Only the items the owner trusted (13/12/2026) are read here; items
 * pending validation are never named, so they stay invisible to every profile on this page.
 *
 * No view computes a number the catalog does not return: stats add additive columns (people,
 * money) or show a single value, never a ratio between two items or a mean of percentages.
 */

export const MODULES = ["pedagogico", "financeiro"] as const;
export type AnalyticsModule = (typeof MODULES)[number];

export const MODULE_LABEL: Record<AnalyticsModule, string> = {
  pedagogico: copyPt.academics,
  financeiro: copyPt.finance,
};

/** The trusted items this page may read; a test keeps every view inside this list. */
export const TRUSTED_ITEMS = [
  "indicadores_pedagogicos",
  "demanda_por_estagio",
  "frequencia_turma",
  "frequencia_semanal",
  "composicao_saude",
  "cobertura_indicadores",
  "retencao_semestral",
  "receita_mensal",
  "receita_anual",
  "meios_pagamento",
  "saldo_vencido",
  "atraso_por_faixa",
  "parcelas_vencidas",
  "posicao_recebiveis",
] as const;
export type TrustedItem = (typeof TRUSTED_ITEMS)[number];

/**
 * How a read follows the period control:
 * - `semester`: the chosen semester (`period.semester`);
 * - `year-months`: the months of the chosen year, up to the current month in the current year;
 * - `year-filter`: the chosen year as the item's `ano` filter;
 * - `today`: today's position, whatever the period.
 */
export type ReadPeriod = "semester" | "year-months" | "year-filter" | "today";

export type ViewRead = {
  key: TrustedItem;
  period: ReadPeriod;
  groupBy?: string[];
  sort?: { column: string; direction: "asc" | "desc" };
  limit?: number;
  /** Display names for category values the catalog sends as codes. */
  relabel?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /** The order of a category's values; others follow in the catalog's order. */
  order?: { column: string; values: readonly string[] };
  /** Numeric columns that identify a row (a year), ignored when deciding the view is empty. */
  keys?: readonly string[];
};

export type AnalyticsView = {
  id: string;
  module: AnalyticsModule;
  title: string;
  /** One line on what is counted, under the title. */
  caption: string;
  reads: Readonly<Record<string, ViewRead>>;
  blocks: Block[];
  exportLabel?: string;
  /** `wide` spans two columns of the grid when there is room; `full` spans the whole row. */
  size?: "wide" | "full";
  chart?: ChartSize;
};

const AGE_ORDER = {
  column: "faixa_etaria",
  values: [
    copyPt.upTo11Years,
    copyPt.value12To17Years,
    copyPt.value18YearsOrMore,
    copyPt.ageNotInformed,
  ],
} as const;

const OVERDUE_ROWS = 10;

export const VIEWS: readonly AnalyticsView[] = [
  {
    id: "indicadores",
    module: "pedagogico",
    title: copyPt.analyticsSemesterIndicators,
    caption: copyPt.analyticsIndicatorsCaption,
    size: "full",
    chart: "md",
    reads: {
      indicadores: {
        key: "indicadores_pedagogicos",
        period: "semester",
        groupBy: ["faixa_etaria"],
        order: AGE_ORDER,
      },
    },
    blocks: [
      {
        type: "stat",
        result: "indicadores",
        label: copyPt.analyticsStudentsThisSemester,
        column: "alunos",
        aggregate: "sum",
      },
      {
        type: "stat",
        result: "indicadores",
        label: copyPt.incidents,
        column: "ocorrencias",
        aggregate: "sum",
      },
      {
        type: "chart",
        result: "indicadores",
        category: "faixa_etaria",
        series: [
          { column: "nota_media", mark: "bar", label: copyPt.analyticsAverageGrade },
          { column: "saude_media", mark: "bar", label: copyPt.analyticsAverageHealth },
          { column: "frequencia_pct", mark: "line", axis: "right", label: copyPt.attendance },
        ],
      },
      {
        type: "table",
        result: "indicadores",
        columns: [
          "faixa_etaria",
          "alunos",
          "frequencia_pct",
          "nota_media",
          "saude_media",
          "ocorrencias",
        ],
      },
    ],
  },
  {
    id: "demanda",
    module: "pedagogico",
    title: copyPt.analyticsWaitingListAndPptAdmissions,
    caption: copyPt.analyticsWaitingListCaption,
    reads: { demanda: { key: "demanda_por_estagio", period: "semester" } },
    blocks: [
      {
        type: "stat",
        result: "demanda",
        label: copyPt.analyticsWaitingForARegularClass,
        column: "fila_regular",
        aggregate: "sum",
      },
      {
        type: "stat",
        result: "demanda",
        label: copyPt.pptEntries,
        column: "entradas_ppt",
        aggregate: "sum",
      },
      {
        type: "chart",
        result: "demanda",
        category: "estagio",
        series: [
          { column: "fila_regular", mark: "bar", label: copyPt.analyticsRegularWaitingList },
          { column: "entradas_ppt", mark: "bar", label: copyPt.pptEntries },
          { column: "nao_informada", mark: "bar", label: copyPt.analyticsNoClassFormat },
        ],
      },
    ],
  },
  {
    id: "retencao",
    module: "pedagogico",
    title: copyPt.analyticsRetentionAndRenewals,
    caption: copyPt.analyticsRetentionCaption,
    size: "wide",
    reads: { retencao: { key: "retencao_semestral", period: "semester", groupBy: ["escola"] } },
    blocks: [
      { type: "stat", result: "retencao", label: copyPt.base, column: "base", aggregate: "sum" },
      { type: "stat", result: "retencao", label: copyPt.exits, column: "saidas", aggregate: "sum" },
      {
        type: "stat",
        result: "retencao",
        label: copyPt.noConfirmation,
        column: "sem_confirmacao",
        aggregate: "sum",
      },
      {
        type: "stat",
        result: "retencao",
        label: copyPt.analyticsDueForRenewal,
        column: "vencimentos",
        aggregate: "sum",
      },
      {
        type: "stat",
        result: "retencao",
        label: copyPt.analyticsRenewed,
        column: "renovacoes",
        aggregate: "sum",
      },
      {
        type: "table",
        result: "retencao",
        columns: ["anterior", "base", "entradas", "transferencias", "saidas", "rescisoes"],
      },
    ],
  },
  {
    id: "cobertura",
    module: "pedagogico",
    title: copyPt.analyticsIndicatorCoverage,
    caption: copyPt.analyticsCoverageCaption,
    size: "wide",
    reads: {
      cobertura: {
        key: "cobertura_indicadores",
        period: "semester",
        groupBy: ["faixa_etaria"],
        order: AGE_ORDER,
      },
    },
    blocks: [
      {
        type: "stat",
        result: "cobertura",
        label: copyPt.students,
        column: "alunos",
        aggregate: "sum",
      },
      {
        type: "stat",
        result: "cobertura",
        label: copyPt.analyticsWithAHealthScore,
        column: "com_indice",
        aggregate: "sum",
      },
      {
        type: "table",
        result: "cobertura",
        columns: ["faixa_etaria", "alunos", "com_chamada", "com_notas", "com_indice", "observados"],
      },
    ],
  },
  {
    id: "saude",
    module: "pedagogico",
    title: copyPt.analyticsAcademicHealthBreakdown,
    caption: copyPt.analyticsHealthCaption,
    reads: {
      saude: {
        key: "composicao_saude",
        period: "semester",
        groupBy: ["faixa_etaria"],
        order: AGE_ORDER,
        relabel: {
          componente: {
            attendance: copyPt.attendance,
            grades: copyPt.grades,
            occurrences: copyPt.incidents,
            interventions: copyPt.interventions,
          },
        },
      },
    },
    blocks: [
      {
        type: "table",
        result: "saude",
        columns: ["faixa_etaria", "componente", "valor", "peso"],
      },
    ],
  },
  {
    id: "receita-mensal",
    module: "financeiro",
    title: copyPt.analyticsExpectedAndReceivedByMonth,
    caption: copyPt.analyticsMonthlyCaption,
    size: "full",
    chart: "md",
    reads: { receita: { key: "receita_mensal", period: "year-months" } },
    blocks: [
      {
        type: "stat",
        result: "receita",
        label: copyPt.analyticsExpectedForThePeriod,
        column: "previsto",
        aggregate: "sum",
      },
      {
        type: "stat",
        result: "receita",
        label: copyPt.analyticsReceivedDuringThePeriod,
        column: "recebido",
        aggregate: "sum",
      },
      {
        type: "stat",
        result: "receita",
        label: copyPt.outstanding,
        column: "em_aberto",
        aggregate: "sum",
      },
      {
        type: "chart",
        result: "receita",
        category: "mes",
        series: [
          { column: "previsto", mark: "bar", label: copyPt.expected2 },
          { column: "recebido", mark: "line", label: copyPt.received },
        ],
      },
    ],
  },
  {
    id: "ano",
    module: "financeiro",
    title: copyPt.analyticsAnnualChargesAndSettlements,
    caption: copyPt.analyticsAnnualCaption,
    reads: { ano: { key: "receita_anual", period: "year-filter", keys: ["ano"] } },
    blocks: [
      {
        type: "stat",
        result: "ano",
        label: copyPt.analyticsScheduledForTheYear,
        column: "previsto",
        aggregate: "sum",
      },
      { type: "stat", result: "ano", label: copyPt.received, column: "recebido", aggregate: "sum" },
      {
        type: "stat",
        result: "ano",
        label: copyPt.analyticsDueToDate,
        column: "ate_hoje",
        aggregate: "sum",
      },
      {
        type: "stat",
        result: "ano",
        label: copyPt.analyticsSettledAgainstAmountsDue,
        column: "liquidado",
        aggregate: "sum",
      },
    ],
  },
  {
    id: "vencido",
    module: "financeiro",
    title: copyPt.analyticsOverdueBalanceByDaysPastDue,
    caption: copyPt.analyticsOverdueCaption,
    exportLabel: copyPt.analyticsDownloadBands,
    reads: {
      faixas: { key: "atraso_por_faixa", period: "today" },
      saldo: { key: "saldo_vencido", period: "today" },
    },
    blocks: [
      {
        type: "stat",
        result: "saldo",
        label: copyPt.overdueBalance,
        column: "saldo",
        aggregate: "sum",
      },
      {
        type: "stat",
        result: "saldo",
        label: copyPt.analyticsPayersInArrears,
        column: "pagadores",
        aggregate: "sum",
      },
      {
        type: "chart",
        result: "faixas",
        category: "faixa",
        series: [
          { column: "saldo", mark: "bar", label: copyPt.overdueBalance },
          { column: "parcelas", mark: "line", axis: "right", label: copyPt.installments },
        ],
      },
    ],
  },
  {
    id: "posicao",
    module: "financeiro",
    title: copyPt.analyticsReceivablesOverview,
    caption: copyPt.analyticsReceivablesCaption,
    reads: { posicao: { key: "posicao_recebiveis", period: "today" } },
    blocks: [
      {
        type: "stat",
        result: "posicao",
        label: copyPt.analyticsExpectedThisMonth,
        column: "previsto",
        aggregate: "sum",
      },
      {
        type: "stat",
        result: "posicao",
        label: copyPt.analyticsReceivedThisMonth,
        column: "recebido",
        aggregate: "sum",
      },
      {
        type: "stat",
        result: "posicao",
        label: copyPt.analyticsOneToSevenDaysOverdue,
        column: "dias_1_7",
        aggregate: "sum",
      },
      {
        type: "stat",
        result: "posicao",
        label: copyPt.analyticsEightToTwentyNineDays,
        column: "dias_8_29",
        aggregate: "sum",
      },
      {
        type: "stat",
        result: "posicao",
        label: copyPt.analytics30DaysOrMore,
        column: "dias_30_mais",
        aggregate: "sum",
      },
    ],
  },
  {
    id: "meios",
    module: "financeiro",
    title: copyPt.analyticsReceiptsByPaymentMethod,
    caption: copyPt.analyticsPaymentMethodsCaption,
    reads: {
      meios: {
        key: "meios_pagamento",
        period: "year-filter",
        sort: { column: "recebido", direction: "desc" },
      },
    },
    blocks: [
      {
        type: "chart",
        result: "meios",
        category: "metodo",
        series: [{ column: "recebido", mark: "bar", label: copyPt.received }],
      },
      { type: "table", result: "meios", columns: ["metodo", "recebido", "pagamentos"] },
    ],
  },
  {
    id: "parcelas",
    module: "financeiro",
    title: copyPt.analyticsOldestOverdueInstallments,
    caption: formatMessage(copyPt.analyticsOldestCaption, OVERDUE_ROWS),
    size: "wide",
    reads: {
      parcelas: {
        key: "parcelas_vencidas",
        period: "today",
        sort: { column: "dias_atraso", direction: "desc" },
        limit: OVERDUE_ROWS,
      },
    },
    blocks: [
      {
        type: "table",
        result: "parcelas",
        columns: ["pagador", "beneficiarios", "vencimento", "dias_atraso", "saldo"],
      },
    ],
  },
];

/** What the page needs from `catalog.list`: which items the person may run. */
export type ListedItem = { key: string; allowed: boolean };

/** The views the listing allows: every item a view reads must be listed and allowed. */
export function offeredViews(listing: readonly ListedItem[]): AnalyticsView[] {
  const allowed = new Set(listing.filter((item) => item.allowed).map((item) => item.key));
  return VIEWS.filter((view) => Object.values(view.reads).every((read) => allowed.has(read.key)));
}

/** The modules with at least one offered view, in a fixed order. */
export function offeredModules(views: readonly AnalyticsView[]): AnalyticsModule[] {
  return MODULES.filter((module) => views.some((view) => view.module === module));
}

/** Whether the view follows the period control (otherwise it shows today's position). */
export function followsPeriod(view: AnalyticsView): boolean {
  return Object.values(view.reads).some((read) => read.period !== "today");
}
