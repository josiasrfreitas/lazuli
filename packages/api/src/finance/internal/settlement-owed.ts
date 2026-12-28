import { settledFrom } from "@lazuli/domain";
import { owedToday, type Account } from "@lazuli/domain/student-ledger";
import { installmentTerms } from "./installment-terms.js";
import type { SettlementItem } from "./settlement-data.js";
import { netCents } from "./settlement-history.js";
import { toDateOnlyString } from "./shared.js";
import { chargeTimeline } from "./student-ledger-timeline.js";

/**
 * What an installment is worth on a day, by the function every page shows it with: the agreed late
 * fee nobody charged yet is in it. For an installment as it will be, before anything is saved.
 */
export function owedOn(item: SettlementItem, today: string): number {
  const history = chargeTimeline(item);
  const receipts = item.allocations
    .filter(({ creditFromId }) => !creditFromId)
    .map((row) => ({
      id: row.receiptId ?? row.id,
      on: toDateOnlyString(row.paymentEntry.date),
      cents: netCents(row),
      method: null,
    }));
  const charge: Account["charge"] = {
    id: item.id,
    kind: item.order.kind,
    description: "",
    enrollmentId: null,
    due: toDateOnlyString(item.dueDate),
    cents: item.amountCents,
    own: { lateFee: installmentTerms(item)?.fixedLateFeeCents ?? null },
    credits: [],
    receipts,
    settled: receipts.length > 0 ? settledFrom(history, receipts) : null,
    canceled: item.waivedAt !== null,
    past: false,
  };
  return owedToday({ charge, enrollment: undefined, history }, today);
}
