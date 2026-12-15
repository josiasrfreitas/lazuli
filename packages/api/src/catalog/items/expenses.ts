import { defineCatalogItem, CatalogInputError, type ItemRequest, type Row } from "../definition.js";

const CENTS = 100;
const YEAR_LENGTH = 4;
const pending = {
  provenance: { kind: "new-pending", appOnly: true },
  requires: ["expenses"],
  filters: {},
  export: {},
} as const;
const scheduled = {
  label: "Valor com vencimento no período",
  humanDescription: "É o total das despesas com vencimento no período, mesmo que já estejam pagas.",
  type: "money",
} as const;
const paid = {
  label: "Pago",
  humanDescription:
    "É o total pago a fornecedores pela data de pagamento. Só entram pagamentos válidos.",
  type: "money",
} as const;
const category = { label: "Categoria", type: "category", source: "free-text" } as const;
const monthly = {
  ...pending,
  period: "months",
  dimensions: { mes: { label: "Mês", type: "date" } },
  groupBy: { default: ["mes"], min: 1, max: 1 },
  // Both series cover all school transactions per calendar month, without filters.
  population: "school",
} as const;

function months(request: ItemRequest): Extract<ItemRequest["period"], { kind: "months" }> {
  if (request.period.kind !== "months")
    throw new CatalogInputError("Informe os meses inicial e final.");
  return request.period;
}
async function series(
  request: ItemRequest,
  read: (year: number) => Promise<Row[]>,
): Promise<{ period: ReturnType<typeof months>; rows: Row[] }> {
  const period = months(request);
  const rows: Row[] = [];
  for (
    let year = Number(period.from.slice(0, YEAR_LENGTH));
    year <= Number(period.to.slice(0, YEAR_LENGTH));
    year++
  ) {
    for (const row of await read(year))
      if (typeof row.mes === "string" && row.mes >= period.from && row.mes <= period.to)
        rows.push(row);
  }
  return { period, rows };
}

export const expenseItems = [
  defineCatalogItem({
    ...monthly,
    key: "despesas_mensais",
    title: "Despesas mensais",
    description:
      "Parcelas pelo mês de vencimento e pagamentos válidos pelo mês de pagamento, em R$.",
    measures: { previsto: scheduled, pago: paid },
    run: (request, reads) =>
      series(request, async (year) => {
        const values = await reads.finance.expenseMonths({ year });
        return values.map((row) => ({
          mes: row.month,
          previsto: row.dueCents / CENTS,
          pago: row.paidCents / CENTS,
        }));
      }),
  }),
  defineCatalogItem({
    ...pending,
    key: "despesas_por_categoria",
    title: "Despesas por categoria",
    description:
      "Soma das parcelas por motivo cadastrado e participação no total com vencimento no período. Sem categoria inclui motivos livres.",
    period: "months",
    dimensions: { categoria: category },
    groupBy: { default: ["categoria"], min: 1, max: 1 },
    measures: {
      previsto: scheduled,
      participacao: {
        label: "Participação no total",
        humanDescription:
          "É a porcentagem das despesas do período que corresponde a essa categoria. Vale a data de vencimento.",
        type: "percent",
      },
    },
    run: async (request, reads) => {
      const period = months(request);
      const values = await reads.finance.expenseCategories({ from: period.from, to: period.to });
      return {
        period,
        rows: values.map((row) => ({
          categoria: row.category,
          previsto: row.dueCents / CENTS,
          participacao: row.share,
        })),
      };
    },
  }),
  defineCatalogItem({
    ...pending,
    key: "posicao_a_pagar",
    title: "Parcelas a pagar hoje e por prazo",
    description:
      "Saldo total em aberto, vencimentos de hoje, próximos 7 e 30 dias e atraso por faixa. Os próximos 30 dias incluem os próximos 7.",
    period: "none",
    dimensions: { faixa: { label: "Prazo", type: "category", source: "controlled" } },
    groupBy: { default: ["faixa"], min: 1, max: 1 },
    measures: {
      saldo: {
        label: "Saldo em aberto",
        humanDescription:
          "É o que ainda falta pagar nessa faixa de prazo. Os próximos trinta dias incluem os próximos sete.",
        type: "money",
      },
    },
    run: async (_request, reads) => {
      const values = await reads.finance.payablesPosition();
      return {
        period: { kind: "none" },
        rows: values.map((row) => ({
          faixa: row.band,
          saldo: row.openCents / CENTS,
        })),
      };
    },
  }),
  defineCatalogItem({
    ...pending,
    key: "maiores_despesas",
    title: "Maiores despesas por categoria e fornecedor",
    description:
      "Até dez combinações de categoria e fornecedor com maior soma de parcelas pelo vencimento no período, em R$.",
    period: "months",
    dimensions: {
      categoria: category,
      fornecedor: { label: "Fornecedor", type: "text", identifiesPerson: true },
    },
    groupBy: { default: ["categoria", "fornecedor"], min: 2, max: 2 },
    measures: { previsto: scheduled },
    run: async (request, reads) => {
      const period = months(request);
      const values = await reads.finance.largestExpenses({ from: period.from, to: period.to });
      return {
        period,
        rows: values.map((row) => ({
          categoria: row.category,
          fornecedor: row.supplier,
          previsto: row.dueCents / CENTS,
        })),
      };
    },
  }),
  defineCatalogItem({
    ...monthly,
    key: "despesas_e_receita",
    title: "Despesas pagas e receita recebida",
    description: "Pagamentos válidos a fornecedores e receita recebida no mesmo mês, em R$.",
    requires: ["expenses", "revenue-totals"],
    export: { listing: "Fluxo de caixa" },
    measures: {
      pago: paid,
      recebido: {
        label: "Recebido",
        humanDescription: "É o que entrou no caixa da escola no mês, já descontados os estornos.",
        type: "money",
      },
    },
    run: (request, reads) =>
      series(request, async (year) => {
        const values = await reads.finance.expenseRevenue({ year });
        return values.map((row) => ({
          mes: row.month,
          pago: row.paidCents / CENTS,
          recebido: row.receivedCents / CENTS,
        }));
      }),
  }),
];
