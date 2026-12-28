import { materialFinalPriceQuote } from "@lazuli/domain";
import type { FinanceDatabase } from "./shared.js";

type Line = {
  id: string;
  amountCents: number;
  plannedExternalInstallments: number | null;
  plannedCardFeePct: { toNumber(): number } | null;
};
type Database = Pick<FinanceDatabase, "order" | "installment" | "materialOrder">;

const cardFee = (cashCents: number, pct: number): number =>
  materialFinalPriceQuote({ cashCents, cardFeePct: pct }).totalCents - cashCents;

/** A planned line keeps its agreed card rate, so its fee follows the new amount. */
async function savePlannedFees(database: Database, lines: Line[]): Promise<number> {
  let total = 0;
  for (const { id, amountCents, plannedCardFeePct } of lines) {
    const fee = cardFee(amountCents, plannedCardFeePct?.toNumber() ?? 0);
    await database.installment.update({ where: { id }, data: { plannedCardFeeCents: fee } });
    total += fee;
  }
  return total;
}

/** The book's own totals follow its installments; the list price stays as it was sold. */
export async function saveSaleTotals(database: Database, orderId: string): Promise<void> {
  const { material, installments } = await database.order.findUniqueOrThrow({
    where: { id: orderId },
    select: {
      material: {
        select: { chargedAmountCents: true, cardFeePct: true, quotedInstallments: true },
      },
      installments: {
        where: { deletedAt: null },
        select: {
          id: true,
          amountCents: true,
          plannedExternalInstallments: true,
          plannedCardFeePct: true,
        },
      },
    },
  });
  // Older imports have no agreed total to follow.
  if (!material || material.chargedAmountCents === null) return;
  const principalCents = installments.reduce((sum, row) => sum + row.amountCents, 0);
  const planned = installments.some((row) => row.plannedExternalInstallments !== null);
  const fees = planned
    ? await savePlannedFees(database, installments)
    : cardFee(principalCents, material.cardFeePct?.toNumber() ?? 0);
  const chargedAmountCents = principalCents + fees;
  await database.materialOrder.update({
    where: { orderId },
    data: {
      chargedAmountCents,
      cardFeeCents: fees,
      quotedInstallmentCents: Math.floor(chargedAmountCents / material.quotedInstallments),
    },
  });
}
