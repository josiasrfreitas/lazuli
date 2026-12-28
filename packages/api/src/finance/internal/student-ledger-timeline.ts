import { saoPauloDateOnly, type SettlementHistory, type SettlementPayment } from "@lazuli/domain";
import type { SettlementItem } from "./settlement-data.js";
import { listedBalanceCents, netCents, settlementHistory } from "./settlement-history.js";

/** Money of another charge has no receipt on this one. */
const sourceOf = ({ id, receiptId, creditFromId }: SettlementItem["allocations"][number]): string =>
  creditFromId ? `credit:${creditFromId}` : (receiptId ?? id);

/** What staff gave up of a charge that had already received something. */
function waivedRest(item: SettlementItem): SettlementPayment[] {
  const owed = listedBalanceCents(item);
  if (!item.waivedAt || owed <= 0 || item.allocations.every((row) => netCents(row) === 0))
    return [];
  return [
    {
      date: saoPauloDateOnly(item.waivedAt),
      amountCents: -owed,
      recordedAt: item.waivedAt.toISOString(),
      mark: "forgiven",
    },
  ];
}

/** The history the server charges from, told by the receipts the page knows. */
export function chargeTimeline(item: SettlementItem): SettlementHistory {
  const history = settlementHistory(item);
  const sources = new Map(item.allocations.map((row) => [row.id, sourceOf(row)]));
  const named = (facts: SettlementPayment[]): SettlementPayment[] =>
    facts.map((fact) => {
      const sourceId = sources.get(fact.sourceId ?? "");
      return sourceId ? { ...fact, sourceId } : fact;
    });
  return {
    ...history,
    payments: named(history.payments),
    refunds: named(history.refunds),
    principalAdjustments: [...named(history.principalAdjustments), ...waivedRest(item)],
    chargeAdjustments: named(history.chargeAdjustments),
    postedInterest: named(history.postedInterest),
  };
}
