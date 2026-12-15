import copyPt from "../../i18n/pt";
import type { CatalogExportRequest } from "~/components/catalog-export-button";

/*
 * The catalog spreadsheets the Analytics panels offer: the same item, input, title and chart that
 * the eleven views of the first Analytics page requested (`views.ts` and `spreadsheet-seam.tsx`
 * on main before the single Analytics page), now attached to the card or panel that shows those
 * numbers. The current semester is implicit (no period), as it was; another semester goes by name.
 */

const MONTH_LENGTH = 7;
const YEAR_LENGTH = 4;
/** The oldest overdue instalments the list shows and the spreadsheet carries. */
export const OLDEST_OVERDUE_ROWS = 10;

type Semester = { semester: string } | undefined;

/** The semester input: none for the current one, the name otherwise. */
function semesterPeriod(chosen: string | null): Semester {
  return chosen === null ? undefined : { semester: chosen };
}

function bySemester(
  chosen: string | null,
  rest: Omit<CatalogExportRequest["input"], "period">,
): CatalogExportRequest["input"] {
  const period = semesterPeriod(chosen);
  return period ? { period, ...rest } : rest;
}

const AGE = ["faixa_etaria"];

/** Indicators by age band, with the grade, health and attendance chart. */
export function indicatorsExport(chosen: string | null): CatalogExportRequest {
  return {
    key: "indicadores_pedagogicos",
    input: bySemester(chosen, { groupBy: AGE }),
    title: copyPt.analyticsSemesterIndicators,
    chart: {
      category: "faixa_etaria",
      series: [
        { column: "nota_media", kind: "bar" },
        { column: "saude_media", kind: "bar" },
        { column: "frequencia_pct", kind: "line" },
      ],
    },
  };
}

/** Who has attendance, grades and a health score, by age band. */
export function coverageExport(chosen: string | null): CatalogExportRequest {
  return {
    key: "cobertura_indicadores",
    input: bySemester(chosen, { groupBy: AGE }),
    title: copyPt.analyticsIndicatorCoverage,
    chart: null,
  };
}

export function compositionExport(chosen: string | null): CatalogExportRequest {
  return {
    key: "composicao_saude",
    input: bySemester(chosen, { groupBy: AGE }),
    title: copyPt.analyticsAcademicHealthBreakdown,
    chart: null,
  };
}

export function retentionExport(chosen: string | null): CatalogExportRequest {
  return {
    key: "retencao_semestral",
    input: bySemester(chosen, { groupBy: ["escola"] }),
    title: copyPt.analyticsRetentionAndRenewals,
    chart: null,
  };
}

export function demandExport(chosen: string | null): CatalogExportRequest {
  return {
    key: "demanda_por_estagio",
    input: bySemester(chosen, {}),
    title: copyPt.analyticsWaitingListAndPptAdmissions,
    chart: {
      category: "estagio",
      series: [
        { column: "fila_regular", kind: "bar" },
        { column: "entradas_ppt", kind: "bar" },
        { column: "nao_informada", kind: "bar" },
      ],
    },
  };
}

/** January to the current month in the current year, January to December in a past one. */
export function monthlyRevenueExport({
  year,
  today,
}: {
  year: number;
  today: string;
}): CatalogExportRequest {
  const last =
    year === Number(today.slice(0, YEAR_LENGTH)) ? today.slice(0, MONTH_LENGTH) : `${year}-12`;
  return {
    key: "receita_mensal",
    input: { period: { from: `${year}-01`, to: last } },
    title: copyPt.analyticsExpectedAndReceivedByMonth,
    chart: {
      category: "mes",
      series: [
        { column: "previsto", kind: "bar" },
        { column: "recebido", kind: "line" },
      ],
    },
  };
}

export function annualRevenueExport(year: number): CatalogExportRequest {
  return {
    key: "receita_anual",
    input: { filters: { ano: String(year) } },
    title: copyPt.analyticsAnnualChargesAndSettlements,
    chart: null,
  };
}

/** Overdue balance in bars and instalments in a line, by days past due; every year, as today. */
export function agingExport(): CatalogExportRequest {
  return {
    key: "atraso_por_faixa",
    input: {},
    title: copyPt.analyticsOverdueBalanceByDaysPastDue,
    chart: {
      category: "faixa",
      series: [
        { column: "saldo", kind: "bar" },
        { column: "parcelas", kind: "line" },
      ],
    },
  };
}

export function positionExport(): CatalogExportRequest {
  return {
    key: "posicao_recebiveis",
    input: {},
    title: copyPt.analyticsReceivablesOverview,
    chart: null,
  };
}

export function methodsExport(year: number): CatalogExportRequest {
  return {
    key: "meios_pagamento",
    input: { filters: { ano: String(year) }, sort: { column: "recebido", direction: "desc" } },
    title: copyPt.analyticsReceiptsByPaymentMethod,
    chart: { category: "metodo", series: [{ column: "recebido", kind: "bar" }] },
  };
}

/** The ten oldest instalments with a collectable balance today, as the list shows them. */
export function oldestOverdueExport(): CatalogExportRequest {
  return {
    key: "parcelas_vencidas",
    input: { sort: { column: "dias_atraso", direction: "desc" }, limit: OLDEST_OVERDUE_ROWS },
    title: copyPt.analyticsOldestOverdueInstallments,
    chart: null,
  };
}

type Months = { from: string; to: string };

/** Expected and received over any run of months, across years. */
export function rollingRevenueExport(period: Months): CatalogExportRequest {
  return {
    key: "receita_mensal",
    input: { period },
    title: copyPt.analyticsExpectedAndReceivedByMonth,
    chart: {
      category: "mes",
      series: [
        { column: "previsto", kind: "bar" },
        { column: "recebido", kind: "line" },
      ],
    },
  };
}

export function resultExport(period: Months): CatalogExportRequest {
  return {
    key: "despesas_e_receita",
    input: { period },
    title: copyPt.blocksMonthlyResult,
    chart: {
      category: "mes",
      series: [
        { column: "recebido", kind: "bar" },
        { column: "pago", kind: "bar" },
      ],
    },
  };
}

export function monthlyExpensesExport(period: Months): CatalogExportRequest {
  return {
    key: "despesas_mensais",
    input: { period },
    title: copyPt.blocksExpenses,
    chart: {
      category: "mes",
      series: [
        { column: "pago", kind: "bar" },
        { column: "previsto", kind: "line" },
      ],
    },
  };
}

export function expenseCategoriesExport(period: Months): CatalogExportRequest {
  return {
    key: "despesas_por_categoria",
    input: { period },
    title: copyPt.blocksCategories,
    chart: { category: "categoria", series: [{ column: "previsto", kind: "bar" }] },
  };
}

export function largestExpensesExport(period: Months): CatalogExportRequest {
  return {
    key: "maiores_despesas",
    input: { period },
    title: copyPt.blocksSuppliers,
    chart: null,
  };
}

/** The overdue instalments behind the largest balances, largest first. */
export function largestOverdueExport(): CatalogExportRequest {
  return {
    key: "parcelas_vencidas",
    input: { sort: { column: "saldo", direction: "desc" } },
    title: copyPt.blocksDebtors,
    chart: null,
  };
}

export function payablesExport(): CatalogExportRequest {
  return { key: "posicao_a_pagar", input: {}, title: copyPt.blocksPayables, chart: null };
}
