import { sql } from "kysely";
import { saoPauloDateOnly } from "@lazuli/domain";
import type { FinanceDatabase } from "./shared.js";
import { ledgerQuery } from "./installments-query.js";
import type { Row } from "../../catalog/definition.js";
import { datasetRequestFor } from "../../run-dataset.js";
import { MAX_GROUPS } from "../../catalog/datasets/receivables.js";
const month = sql<string>`left("dueDate",7)`;
const dimensions = {
  // Reduce all beneficiaries before grouping so no installment is counted twice.
  turma: sql<string>`
    (
    select case count(distinct c.id)
      when 0 then 'Sem turma'
      when 1 then 'Turma ' || min(c.internal_code)
      else 'Várias turmas' end
    from "Enrollment" e
    join "Class" c on c.id = e.class_id and c.deleted_at is null
    join "Student" s on s.id = e.student_id and s.deleted_at is null
    where e.deleted_at is null and e.entry_date <= ledger."dueDate"::date
      and (e.exit_date is null or e.exit_date > ledger."dueDate"::date)
      and e.student_id in (
        select b.student_id from "OrderBeneficiary" b
          where b.order_id = ledger."orderId" and b.deleted_at is null
        union
        select k.student_id from "Order" o join "Contract" k on k.id = o.contract_id
          where o.id = ledger."orderId" and k.deleted_at is null
      )
    )
  `,
  mes: month,
  ano: sql<string>`left("dueDate",4)`,
  tipo_cobranca: sql<string>`origin`,
  situacao: sql<string>`status`,
  pagador: sql<string>`"payerName"`,
};
const measures = {
  ticket: sql<number>`round(sum("expectedAmountCents") / (100.0 * nullif(count(distinct "payerId"),0)),2)::float8`,
  parcelas: sql<number>`count(*)::integer`,
  pagadores: sql<number>`count(distinct "payerId")::integer`,
  saldo: sql<number>`(coalesce(sum("collectibleBalanceCents"),0)/100.0)::float8`,
  previsto: sql<number>`(coalesce(sum("expectedAmountCents"),0)/100.0)::float8`,
};

export async function readReceivablesDataset(tx: FinanceDatabase): Promise<Row[]> {
  const request = datasetRequestFor(tx);
  const ledger = ledgerQuery({
    kysely: tx.$kysely,
    businessDate: saoPauloDateOnly(new Date()),
    search: undefined,
  });
  const groups = request.groupBy.map((key) => dimensions[key]);
  if (request.groupBy.includes("pagador")) groups.push(sql<string>`"payerId"`);
  const selected = new Set(request.measures);
  selected.add("pagadores");
  const projection = [
    ...request.groupBy.map((key) => dimensions[key].as(key)),
    ...[...selected].map((key) => measures[key].as(key)),
  ];
  let query = ledger.selectFrom("ledger").select(projection).where("status", "!=", "WAIVED");
  if (request.groupBy.includes("pagador")) query = query.select("payerId as pagador_id");
  for (const filter of request.filters) {
    query =
      filter.column === "pagador"
        ? query.where("payerId", "=", filter.value)
        : query.where("status", "=", filter.value);
  }
  if (request.period)
    query = query.where(month, ">=", request.period.from).where(month, "<=", request.period.to);
  if (groups.length > 0) query = query.groupBy(groups);
  if (request.sort) query = query.orderBy(sql.ref(request.sort.column), request.sort.direction);
  for (const key of groups) query = query.orderBy(key);
  return query.limit(MAX_GROUPS + 1).execute();
}
