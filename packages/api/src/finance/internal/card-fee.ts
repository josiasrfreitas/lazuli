import { cardFeeQuote } from "@lazuli/domain";
import type { PaymentOperationInput } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import type { SettlementItem } from "./settlement-data.js";
import { readMaterialPrice } from "./settings.js";
import type { FinanceDatabase } from "./shared.js";

type Receipt = PaymentOperationInput["receipts"][number];

/** What the form needs to suggest the fee of one book charge; the person can still change it. */
export type CardFeeTerms = {
  /** Agreed at enrollment, for that number of card installments. */
  agreed: { pct: number; times: number } | null;
  /** The school's current rates, by number of card installments. */
  configured: Record<string, number>;
};

export function isBook(item: SettlementItem): boolean {
  return item.order.kind === "MATERIAL";
}

export async function configuredCardFees(
  database: FinanceDatabase,
): Promise<Record<string, number>> {
  return (await readMaterialPrice(database))?.cardFeeRates ?? {};
}

export function agreedCardFee(item: SettlementItem): CardFeeTerms["agreed"] {
  if (item.plannedPaymentMethod)
    return item.plannedPaymentMethod.allowsExternalInstallments && item.plannedCardFeePct !== null
      ? {
          pct: item.plannedCardFeePct.toNumber(),
          times: item.plannedExternalInstallments ?? 1,
        }
      : null;
  // A line planned without a method has agreed on nothing; older sales keep it on the sale.
  const { material } = item.order;
  if (item.plannedExternalInstallments !== null || material?.payment !== "INSTALLMENTS")
    return null;
  return material.cardFeePct === null
    ? null
    : { pct: material.cardFeePct.toNumber(), times: material.quotedInstallments };
}

/**
 * Only books paid in credit have a fee, and then it is never left out. The form shows the amount,
 * so it must be the one the server finds.
 */
export function assertCardFee(
  receipt: Receipt,
  context: { items: SettlementItem[]; credit: boolean },
): void {
  const books = new Set(context.items.filter((item) => isBook(item)).map((item) => item.id));
  const priceCents = receipt.allocations
    .filter((row) => books.has(row.installmentId))
    .reduce((sum, row) => sum + row.amountCents, 0);
  const { cardFee } = receipt;
  if (priceCents === 0 || !context.credit) {
    if (cardFee) throw badRequest("A taxa do cartão só existe para livros pagos no crédito.");
    return;
  }
  if (!cardFee) throw badRequest("Informe a taxa do cartão dos livros e confirme de novo.");
  if (quotedFee(priceCents, cardFee) !== cardFee.feeCents)
    throw badRequest("A taxa do cartão mudou. Confira os valores e confirme de novo.");
}

function quotedFee(priceCents: number, fee: NonNullable<Receipt["cardFee"]>): number {
  try {
    return cardFeeQuote({ priceCents, cardFeePct: fee.pct, bearer: fee.bearer }).feeCents;
  } catch {
    throw badRequest("O valor no cartão com a taxa passa do limite permitido.");
  }
}
