import { TRPCError } from "@trpc/server";
import type { PaymentPreviewInput } from "@lazuli/validators";
import {
  agreementAfter,
  loadSettlementItems,
  settlementLine,
  type SettlementLine,
} from "./settlement-data.js";
import { agreedCardFee, configuredCardFees, isBook, type CardFeeTerms } from "./card-fee.js";
import { PaymentGuidanceError, type PaymentGuidance } from "./payment-guidance.js";
import type { FinanceDatabase } from "./shared.js";

export type PaymentPreviewRow = {
  installmentId: string;
  line: SettlementLine | null;
  error: string | null;
  /** What the error asks for, as data; absent when it is not about an amount that does not fit. */
  guidance?: PaymentGuidance;
  /** A negotiation in force dated after the payment, which staff may want to undo. */
  agreementDate?: string;
  /** Present on book charges, the only ones with a card fee. */
  cardFee?: CardFeeTerms;
};
export async function previewPayments(input: {
  database: FinanceDatabase;
  values: PaymentPreviewInput;
  now: Date;
}): Promise<PaymentPreviewRow[]> {
  const items = await loadSettlementItems(
    input.database,
    input.values.items.map((row) => row.installmentId),
  );
  const configured = items.some((item) => isBook(item))
    ? await configuredCardFees(input.database)
    : {};
  return input.values.items.map((row) => {
    const item = items.find((entry) => entry.id === row.installmentId);
    if (!item)
      return { installmentId: row.installmentId, line: null, error: "Parcela não encontrada." };
    const agreed = agreementAfter(item, input.values.date);
    const agreement = agreed ? { agreementDate: agreed } : {};
    try {
      return {
        installmentId: item.id,
        line: settlementLine({
          item,
          date: input.values.date,
          amountCents: row.amountCents,
          charges: row.charges,
          now: input.now,
        }),
        error: null,
        ...agreement,
        ...(isBook(item) ? { cardFee: { agreed: agreedCardFee(item), configured } } : {}),
      };
    } catch (error) {
      if (!(error instanceof TRPCError)) throw error;
      const guidance = error instanceof PaymentGuidanceError ? { guidance: error.guidance } : {};
      return {
        installmentId: item.id,
        line: null,
        error: error.message,
        ...guidance,
        ...agreement,
      };
    }
  });
}
