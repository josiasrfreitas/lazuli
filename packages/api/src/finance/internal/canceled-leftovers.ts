import type { InstallmentAdjustment } from "@lazuli/db";
import type { FinanceDatabase } from "./shared.js";

/**
 * Cancelling a receipt takes out what it had charged and discounted. The version before the finance
 * page only recorded the cancellation, so the late fee, the interest and the discount of those
 * receipts are still on the installment. While no receipt stands there, they count for nothing.
 * Once another one stands they are left alone: it may have been settled with them.
 *
 * The rule is written twice, for rows already read and for queries; both have to say the same.
 */
type Entry = Pick<InstallmentAdjustment, "role" | "paymentAllocationId">;
type Allocation = {
  id: string;
  amountCents: number;
  reversals: ReadonlyArray<{ amountCents: number; reversal: { kind: string } }>;
};

const stands = ({ amountCents, reversals }: Allocation): boolean =>
  reversals.every(({ reversal }) => reversal.kind !== "CANCELLATION") ||
  reversals.reduce((left, line) => left - line.amountCents, amountCents) > 0;

export function withoutLeftovers<Row extends Entry>(
  adjustments: Row[],
  allocations: Allocation[],
): Row[] {
  if (allocations.length === 0 || allocations.some((row) => stands(row))) return adjustments;
  const cancelled = new Set(allocations.map(({ id }) => id));
  return adjustments.filter(
    ({ role, paymentAllocationId }) =>
      !role?.startsWith("RECEIPT_") ||
      paymentAllocationId === null ||
      !cancelled.has(paymentAllocationId),
  );
}

/** True for a leftover; `entry` is how the query calls its "InstallmentAdjustment". */
export const leftoverSql = (entry: string): string => `(
  ${entry}.payment_allocation_id is not null
  and ${entry}.role::text like 'RECEIPT%'
  and exists (
    select 1 from "PaymentAllocation" made
    join "PaymentEntry" made_payment on made_payment.id = made.payment_entry_id
    where made.id = ${entry}.payment_allocation_id and made.installment_id = ${entry}.installment_id
      and made.deleted_at is null and made_payment.deleted_at is null
  )
  and not exists (
    select 1 from "PaymentAllocation" held
    join "PaymentEntry" held_payment on held_payment.id = held.payment_entry_id
    left join lateral (
      select bool_or(reversal.kind = 'CANCELLATION') as cancelled, sum(line.amount_cents) as cents
      from payment_reversal_allocations line
      join payment_reversals reversal on reversal.id = line.payment_reversal_id
      where line.payment_allocation_id = held.id
        and line.deleted_at is null and reversal.deleted_at is null
    ) returned on true
    where held.installment_id = ${entry}.installment_id
      and held.deleted_at is null and held_payment.deleted_at is null
      and (returned.cancelled is not true or held.amount_cents > returned.cents)
  )
)`;

/**
 * Takes them out for good before anything is written, or the next receipt would bring them back.
 * Run under the installments' lock.
 */
export async function releaseLeftovers(
  database: Pick<FinanceDatabase, "$executeRawUnsafe">,
  installmentIds: string[],
): Promise<void> {
  await database.$executeRawUnsafe(
    `UPDATE "InstallmentAdjustment" entry
    SET deleted_at = now(), updated_at = now()
    WHERE entry.installment_id = ANY($1::uuid[]) AND entry.deleted_at IS NULL
      AND ${leftoverSql("entry")}`,
    installmentIds,
  );
}
