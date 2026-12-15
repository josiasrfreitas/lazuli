import { cardFeeQuote } from "@lazuli/domain";
import type { PaymentCardFee, PaymentOperationInput } from "@lazuli/validators";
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
  const price = await readMaterialPrice(database);
  return price?.cardFeeRates ?? {};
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
  if (!cardFee) throw missingCardFee();
  if (quotedFee(priceCents, cardFee) !== cardFee.feeCents)
    throw badRequest("A taxa do cartão mudou. Confira os valores e confirme de novo.");
}

const missingCardFee = (): ReturnType<typeof badRequest> =>
  badRequest("Informe a taxa do cartão dos livros e confirme de novo.");

/** Every way of registering asks this, so none can lose the fee of a book paid in credit. */
export async function assertFeeKept(
  database: FinanceDatabase,
  receipt: {
    credit: boolean;
    cardFee: PaymentCardFee | undefined;
    allocations: { installmentId: string }[];
  },
): Promise<void> {
  if (!receipt.credit || receipt.cardFee) return;
  const ids = receipt.allocations.map((row) => row.installmentId);
  const books = await database.installment.count({
    where: { id: { in: ids }, order: { kind: "MATERIAL" } },
  });
  if (books > 0) throw missingCardFee();
}

/** A book sold as already received: the sale says what the card took on top of its price. */
export async function soldCardFee(
  database: FinanceDatabase,
  sale: { installmentId: string; method: string },
): Promise<PaymentCardFee | undefined> {
  const [terms, method] = await Promise.all([
    database.materialOrder.findFirst({
      where: { order: { installments: { some: { id: sale.installmentId } } } },
      select: { cardFeePct: true, cardFeeCents: true },
    }),
    database.paymentMethod.findUnique({
      where: { code: sale.method },
      select: { allowsExternalInstallments: true },
    }),
  ]);
  const feeCents = terms?.cardFeeCents ?? 0;
  if (feeCents === 0 && !method?.allowsExternalInstallments) return undefined;
  return { pct: terms?.cardFeePct?.toNumber() ?? 0, bearer: "STUDENT", feeCents };
}

function quotedFee(priceCents: number, fee: NonNullable<Receipt["cardFee"]>): number {
  try {
    return cardFeeQuote({ priceCents, cardFeePct: fee.pct, bearer: fee.bearer }).feeCents;
  } catch {
    throw badRequest("O valor no cartão com a taxa passa do limite permitido.");
  }
}
