import type { InstallmentAdjustment } from "@lazuli/db";
import { remainingAllocationCents } from "./payment-net.js";
import type { FinanceDatabase } from "./shared.js";

/**
 * What the import wrote to make an installment match the money already received for it. It never
 * said which receipt it was for, but it is no agreement: without that money, it means nothing.
 */
export const IMPORT_MATCHES = [
  "Conciliação da parcela quitada pelo valor registrado na origem",
  "Conciliação de mensalidade quitada pelo valor registrado na origem",
];
const matchesImport = ({ role, paymentAllocationId, reason }: Entry): boolean =>
  role === null &&
  paymentAllocationId === null &&
  IMPORT_MATCHES.some((start) => reason?.startsWith(start));

/**
 * Cancelling a receipt takes out what it had charged and discounted. The version before the finance
 * page only recorded the cancellation, so the late fee, the interest and the discount of those
 * receipts are still on the installment. While no receipt stands there, they count for nothing.
 * Once another one stands they are left alone: it may have been settled with them.
 *
 * The rule is written twice, for rows already read and for queries; both have to say the same.
 */
type Entry = Pick<InstallmentAdjustment, "role" | "paymentAllocationId" | "reason">;
type Allocation = {
  id: string;
  amountCents: number;
  reversals: ReadonlyArray<{ amountCents: number; reversal: { kind: string } }>;
};

const stands = (allocation: Allocation): boolean =>
  allocation.reversals.every(({ reversal }) => reversal.kind !== "CANCELLATION") ||
  remainingAllocationCents(allocation) > 0;

export function withoutLeftovers<Row extends Entry>(
  adjustments: Row[],
  allocations: Allocation[],
): Row[] {
  if (allocations.length === 0 || allocations.some((row) => stands(row))) return adjustments;
  const cancelled = new Set(allocations.map(({ id }) => id));
  return adjustments.filter((entry) => {
    const { role, paymentAllocationId } = entry;
    if (matchesImport(entry)) return false;
    return (
      !role?.startsWith("RECEIPT_") ||
      paymentAllocationId === null ||
      !cancelled.has(paymentAllocationId)
    );
  });
}

export const matchesImportSql = (entry: string): string => `(
  ${entry}.role is null and ${entry}.payment_allocation_id is null
  and (${IMPORT_MATCHES.map((start) => `${entry}.reason like '${start}%'`).join(" or ")})
) is true`;

/** True for a leftover; `entry` is how the query calls its "InstallmentAdjustment". */
export const leftoverSql = (entry: string): string => `(
  (
    (
      ${entry}.role::text like 'RECEIPT%'
      and exists (
        select 1 from "PaymentAllocation" made
        join "PaymentEntry" made_payment on made_payment.id = made.payment_entry_id
        where made.id = ${entry}.payment_allocation_id
          and made.installment_id = ${entry}.installment_id
          and made.deleted_at is null and made_payment.deleted_at is null
      )
    ) or (
      ${matchesImportSql(entry)}
      and exists (
        select 1 from "PaymentAllocation" known
        join "PaymentEntry" known_payment on known_payment.id = known.payment_entry_id
        where known.installment_id = ${entry}.installment_id
          and known.deleted_at is null and known_payment.deleted_at is null
      )
    )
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
) is true`;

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
