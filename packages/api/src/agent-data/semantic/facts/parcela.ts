import { sql, type AliasedExpression } from "kysely";
import type { Event, FactScope } from "./types.js";
import { terms, measure } from "../definitions.js";
import { ledgerQuery } from "../../../finance/index.js";
import { billingDimensions, aging } from "../dimensions.js";
type Charge = Event & {
  dias: number;
  previsto: number;
  saldo: number;
  pagador: string;
  payer_id: string;
  tipo_cobranca: string;
  situacao: string;
};
function charges({ db, today, request }: FactScope): AliasedExpression<Charge, "event"> {
  let ledger = ledgerQuery({
    kysely: db,
    businessDate: today,
    search: undefined,
    allocationThrough: request.measures?.includes("parcela.taxa_recebimento") ? today : undefined,
  })
    .selectFrom("ledger")
    .select([
      "orderId",
      "installmentId",
      "dueDate",
      "overdueDays",
      "payerId",
      "payerName",
      "status",
      "origin",
      "expectedAmountCents",
      "collectibleBalanceCents",
    ])
    .where("status", "!=", "WAIVED");
  for (const filter of request.filters) {
    if (filter.column === "tipo_cobranca") {
      ledger = ledger.where("origin", "=", filter.value);
      continue;
    }
    if (filter.column !== "pagador" && filter.column !== "situacao")
      throw new Error("Filtro inválido");
    ledger =
      filter.column === "pagador"
        ? ledger.where("payerId", "=", filter.value)
        : ledger.where("status", "=", filter.value);
  }
  return db
    .selectFrom(ledger.as("charge"))
    .innerJoin("Order as orders", "orders.id", "charge.orderId")
    .leftJoin("Contract as contract", (join) =>
      join.onRef("contract.id", "=", "orders.contract_id").on("contract.deleted_at", "is", null),
    )
    .leftJoin("OrderBeneficiary as beneficiary", (join) =>
      join.onRef("beneficiary.order_id", "=", "orders.id").on("beneficiary.deleted_at", "is", null),
    )
    .select(({ fn }) => [
      sql<Date>`charge."dueDate"::date`.as("day"),
      fn.coalesce("contract.student_id", "beneficiary.student_id").as("student_id"),
      sql<null>`null::uuid`.as("enrollment_id"),
      sql<boolean>`charge."dueDate" <= ${today}`.as("matured"),
      "charge.expectedAmountCents as previsto",
      "charge.collectibleBalanceCents as saldo",
      "charge.payerId as payer_id",
      "charge.installmentId as installment_id",
      "charge.payerName as pagador",
      "charge.status as situacao",
      "charge.overdueDays as dias",
      "charge.origin as tipo_cobranca",
    ])
    .as("event");
}

const totals = "revenue-totals";
export const parcela = {
  source: charges,
  name: "parcela",
  dimensions: [...billingDimensions, ...aging],
  measures: [
    measure("parcela.taxa_recebimento", [
      totals,
      "Taxa de recebimento",
      "ratio",
      "ratio",
      "Pago até hoje das parcelas que venceram no período, por turma do vencimento. Baixas líquidas limitadas ao previsto ajustado de cada parcela.",
      "É a porcentagem já recebida do que venceu até hoje no período. Cada parcela contribui no máximo com seu valor ajustado.",
      sql<number>`
        round(100.0 * sum(previsto-saldo) filter (where matured) /
        nullif(sum(previsto) filter (where matured),0),2)::float8
      `,
    ]),
    measure("parcela.previsto", [
      totals,
      "Previsto",
      "money",
      "sum",
      terms.Receita.description,
      "É o que está previsto para entrar no período, já com os ajustes. Vale a data de vencimento, mesmo nas férias, e não a de pagamento. Pedidos cancelados e parcelas dispensadas ficam de fora.",
      sql<number>`(coalesce(sum(previsto),0)/100.0)::float8`,
    ]),
    measure("parcela.saldo", [
      "contracts-receivables",
      "Saldo cobrável",
      "money",
      "sum",
      "Saldo atual por vencimento, mínimo zero. Baixas líquidas posteriores ao recorte também reduzem o saldo. Não reconstitui posição histórica.",
      "É o que ainda falta receber das parcelas do período. Pagamentos posteriores também reduzem o saldo, que nunca fica negativo por parcela.",
      sql<number>`(coalesce(sum(saldo),0)/100.0)::float8`,
    ]),
    measure("parcela.parcelas", [
      "contracts-receivables",
      "Parcelas",
      "count",
      "count",
      "Parcelas ativas não dispensadas",
      "É a quantidade de parcelas pelo vencimento. Pedidos cancelados e parcelas dispensadas ficam de fora.",
      sql<number>`count(*)::int`,
    ]),
    measure("parcela.pagadores", [
      totals,
      "Pagadores distintos das parcelas",
      "people",
      "count_distinct",
      "Pagadores distintos no recorte",
      "São os pagadores das parcelas do período. Cada um conta uma vez, mesmo com várias parcelas.",
      sql<number>`count(distinct payer_id)::int`,
    ]),
    measure("parcela.ticket", [
      totals,
      "Ticket médio",
      "money",
      "ratio",
      terms["Ticket médio por pagador"].description,
      "É o valor mensal médio previsto por pagador. O total previsto é dividido pela soma das contagens mensais de pagadores, contando cada pessoa uma vez por mês.",
      sql<number>`round(sum(previsto)/(100.0*nullif(count(distinct (payer_id, date_trunc('month', event.day))),0)),2)::float8`,
    ]),
  ],
} as const;
