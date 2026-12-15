import { sql, type AliasedExpression } from "kysely";
import { measure } from "../definitions.js";
import { billingDimensions, contract, paymentAxes } from "../dimensions.js";
import type { Event, FactScope } from "./types.js";

// Finance dashboard dates: a cancellation corrects the original entry, a refund moves cash later.
const movements = sql`
  select id payment_id, null::uuid reversal_id, date as day, amount_cents cents
  from "PaymentEntry" where deleted_at is null
  union all
  select p.id, r.id, case when r.kind='CANCELLATION' then p.date else r.occurred_on end, -r.amount_cents
  from payment_reversals r join "PaymentEntry" p on p.id=r.payment_entry_id
  where r.deleted_at is null and p.deleted_at is null
`;

// Attribute only the reversed installments. Keep any unallocated balance once, without a class.
const allocations = sql`
  select payment_entry_id payment_id, null::uuid reversal_id, installment_id, amount_cents cents
  from "PaymentAllocation" where deleted_at is null
  union all
  select a.payment_entry_id, r.payment_reversal_id, a.installment_id, -r.amount_cents
  from payment_reversal_allocations r
  join "PaymentAllocation" a on a.id=r.payment_allocation_id and a.deleted_at is null
  where r.deleted_at is null
`;

function payments({ today, request }: FactScope): AliasedExpression<Event, "event"> {
  const method = request.filters.find((filter) => filter.column === "metodo");
  return sql<Event>`
    (
    with movements as (${movements}), allocations as (${allocations}),
    attributed as (
      select m.payment_id, m.reversal_id, m.day, a.installment_id, a.cents
      from movements m join allocations a on a.payment_id=m.payment_id
        and a.reversal_id is not distinct from m.reversal_id
    ), portions as (
      select * from attributed
      union all
      select m.payment_id, m.reversal_id, m.day, null::uuid, m.cents-coalesce(sum(a.cents),0)
      from movements m left join attributed a on a.payment_id=m.payment_id
        and a.reversal_id is not distinct from m.reversal_id
      group by m.payment_id,m.reversal_id,m.day,m.cents
      having m.cents<>coalesce(sum(a.cents),0)
    )
    select part.day, p.date payment_day, part.cents,
      case when part.reversal_id is null then p.id end entry_id,
      case when part.reversal_id is null then p.payer_id end paid_by,
      p.payer_id, payer.name pagador, method.name metodo,
      coalesce(c.student_id,b.student_id) student_id, null::uuid enrollment_id,
      coalesce(o.kind::text,'Sem cobrança') tipo_cobranca,
      case when c.id is null then 'Sem contrato' else 'Com contrato' end contrato
    from portions part
    join "PaymentEntry" p on p.id=part.payment_id and p.deleted_at is null
    join "Payer" payer on payer.id=p.payer_id
    join payment_methods method on method.code=p.method
    left join "Installment" i on i.id=part.installment_id
    left join "Order" o on o.id=i.order_id
    left join "Contract" c on c.id=o.contract_id and c.deleted_at is null
    left join "OrderBeneficiary" b on b.order_id=o.id and b.deleted_at is null
    where part.day<=${today}::date ${method ? sql`and method.name = ${method.value}` : sql``}
    )
  `.as("event");
}

const totals = "revenue-totals";
export const pagamento = {
  name: "pagamento",
  source: payments,
  dimensions: [
    ...billingDimensions.filter((axis) => axis.name !== "situacao"),
    ...paymentAxes,
    contract,
  ],
  measures: [
    measure("pagamento.recebido", [
      totals,
      "Entradas no caixa",
      "money",
      "sum",
      "Entradas até hoje, com cancelamentos na data do pagamento e devoluções na data da devolução. Método e turma do pagamento original, valores por parcela.",
      "É o que entrou no caixa até hoje, já descontados os estornos. Cancelamentos reduzem o valor na data do pagamento e devoluções na data da devolução.",
      sql<number>`(coalesce(sum(event.cents),0)/100.0)::float8`,
    ]),
    measure("pagamento.pagamentos", [
      totals,
      "Pagamentos",
      "count",
      "count_distinct",
      "Pagamentos distintos pela data de entrada, inclusive os estornados",
      "É a quantidade de pagamentos pela data de entrada. Mesmo um pagamento estornado conta uma vez.",
      sql<number>`count(distinct event.entry_id)::int`,
    ]),
    measure("pagamento.pagadores_distintos", [
      totals,
      "Pagadores distintos com pagamento",
      "people",
      "count_distinct",
      "Pagadores com entrada no período, sem contar estornos como entradas",
      "São as pessoas que fizeram pagamentos no período. Cada uma conta uma vez e estornos não contam como novos pagamentos.",
      sql<number>`count(distinct event.paid_by)::int`,
    ]),
  ],
} as const;
