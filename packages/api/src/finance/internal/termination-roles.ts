import type { FinanceInstallmentRow } from "@lazuli/validators";
import { sql } from "kysely";
import type { FinanceDatabase } from "./shared.js";

type TerminationRole = NonNullable<FinanceInstallmentRow["terminationRole"]>;

/**
 * Tells the settlement of an ended contract, and the installments it replaced, from ordinary
 * charges and forgiven debt. The snapshot kept at the termination is the only record of both.
 */
export async function withTerminationRoles<
  Row extends Pick<FinanceInstallmentRow, "installmentId" | "origin" | "status">,
>(
  database: FinanceDatabase,
  rows: Row[],
): Promise<(Row & { terminationRole?: TerminationRole })[]> {
  const ids = rows
    .filter((row) => row.origin === "OTHER" || row.status === "WAIVED")
    .map((row) => row.installmentId);
  if (ids.length === 0) return rows;
  const found = await sql<{ id: string; role: TerminationRole }>`
    select installment.id::text as id,
      case when installment.order_id::text = contract.termination_snapshot->>'settlementOrderId'
        then 'SETTLEMENT' else 'REPLACED' end as role
    from "Installment" installment
    join "Order" charge on charge.id = installment.order_id
    join "Contract" contract on contract.id = charge.contract_id
      or contract.termination_snapshot->>'settlementOrderId' = charge.id::text
    where installment.id = any(${ids}::uuid[])
      and contract.termination_snapshot->>'settlementOrderId' is not null
      and (
        charge.id::text = contract.termination_snapshot->>'settlementOrderId'
        or (
          installment.waived_at is not null
          and contract.termination_snapshot->'lines'
            @> jsonb_build_array(jsonb_build_object('id', installment.id::text))
          and not coalesce(contract.termination_snapshot->'waivedInstallmentIds', '[]'::jsonb)
            @> to_jsonb(installment.id::text)
          and installment.due_date <= coalesce(
            contract.termination_snapshot->>'effectiveDate',
            contract.termination_snapshot->>'today'
          )::date
        )
      )
  `.execute(database.$kysely);
  const roles = new Map(found.rows.map(({ id, role }) => [id, role]));
  return rows.map((row) => {
    const terminationRole = roles.get(row.installmentId);
    return terminationRole ? { ...row, terminationRole } : row;
  });
}
