import { isCardFee } from "@lazuli/domain";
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
    if (cardFee) throw feeOnlyInCredit();
    return;
  }
  if (!cardFee) throw missingCardFee();
  if (!feeMatches(priceCents, cardFee))
    throw badRequest("A taxa do cartão mudou. Confira os valores e confirme de novo.");
}

const feeOnlyInCredit = (): ReturnType<typeof badRequest> =>
  badRequest("A taxa do cartão só existe para livros pagos no crédito.");

const missingCardFee = (): ReturnType<typeof badRequest> =>
  badRequest("Informe a taxa do cartão dos livros e confirme de novo.");

/**
 * Every way of registering asks this: none can lose the fee of a book paid in credit, and none can
 * record one on a payment that was not in credit.
 */
export async function assertFeeFitsMethod(
  database: FinanceDatabase,
  receipt: {
    credit: boolean;
    cardFee: PaymentCardFee | undefined;
    allocations: { installmentId: string }[];
  },
): Promise<void> {
  if (!receipt.credit && receipt.cardFee) throw feeOnlyInCredit();
  if (!receipt.credit || receipt.cardFee) return;
  const ids = receipt.allocations.map((row) => row.installmentId);
  const books = await database.installment.count({
    where: { id: { in: ids }, order: { kind: "MATERIAL" } },
  });
  if (books > 0) throw missingCardFee();
}

/** The card price holds a fee, so a book already received in another method cannot be sold by it. */
export async function assertPriceFitsMethod(
  database: FinanceDatabase,
  sale: { payment: "CASH" | "INSTALLMENTS"; receivedMethod?: string | undefined },
): Promise<void> {
  if (sale.payment === "CASH" || !sale.receivedMethod) return;
  const method = await database.paymentMethod.findUnique({
    where: { code: sale.receivedMethod },
    select: { allowsExternalInstallments: true },
  });
  if (!method?.allowsExternalInstallments)
    throw badRequest(
      "O preço no cartão só vale para livro recebido no crédito. Use o preço à vista.",
    );
}

/** A book sold as already received in credit: the sale says what the card took on top of it. */
export async function soldCardFee(
  database: FinanceDatabase,
  sale: { installmentId: string; method: string },
): Promise<PaymentCardFee | undefined> {
  const method = await database.paymentMethod.findUnique({
    where: { code: sale.method },
    select: { allowsExternalInstallments: true },
  });
  if (!method?.allowsExternalInstallments) return undefined;
  const terms = await database.materialOrder.findFirst({
    where: { order: { installments: { some: { id: sale.installmentId } } } },
    select: { cardFeePct: true, cardFeeCents: true },
  });
  return {
    pct: terms?.cardFeePct?.toNumber() ?? 0,
    bearer: "STUDENT",
    feeCents: terms?.cardFeeCents ?? 0,
  };
}

function feeMatches(priceCents: number, fee: PaymentCardFee): boolean {
  try {
    return isCardFee({
      priceCents,
      cardFeePct: fee.pct,
      bearer: fee.bearer,
      feeCents: fee.feeCents,
    });
  } catch {
    throw badRequest("O valor no cartão com a taxa passa do limite permitido.");
  }
}
