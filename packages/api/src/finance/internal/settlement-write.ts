import { PUNCTUALITY_REASONS, type SettlementLine } from "./settlement-data.js";
import { badRequest } from "../../trpc/errors.js";
import { type FinanceDatabase, toDateOnly } from "./shared.js";

const REASONS = {
  interest: "Juros contratuais",
  forgiven: "Encargos perdoados com o desconto de pontualidade",
  typedFee: "Multa informada no recebimento",
  typedInterest: "Juros informados no recebimento",
  replaced: "Juros contratuais substituídos pelos juros informados",
} as const;
/** Adjustments a payment writes with itself; nothing else links them to it. */
export const PAYMENT_REASONS: ReadonlySet<string> = new Set([
  ...Object.values(REASONS),
  ...Object.values(PUNCTUALITY_REASONS),
]);

export function assertReceivablePayment(line: SettlementLine): void {
  const { quote } = line;
  if (quote.receivedCents <= 0 || quote.settlementCents <= 0 || quote.remainingCents < 0) {
    throw badRequest(
      `Parcela ${line.installmentId}: valor deve ser positivo e não exceder a quitação.`,
    );
  }
}

export async function persistSettlementAdjustments(input: {
  database: FinanceDatabase;
  staffUserId: string;
  date: string;
  lines: SettlementLine[];
}): Promise<void> {
  for (const line of input.lines) {
    const adjustments = [
      {
        type: "INTEREST" as const,
        amountCents: line.quote.newInterestCents,
        reason: REASONS.interest,
      },
      {
        type: "DISCOUNT" as const,
        amountCents: -line.quote.discountCents,
        reason: line.punctuality ? PUNCTUALITY_REASONS.granted : PUNCTUALITY_REASONS.onTime,
      },
    ];
    for (const adjustment of [
      ...adjustments,
      ...manualAdjustments(line),
      ...forgivenAdjustments(line),
    ]) {
      if (adjustment.amountCents === 0) continue;
      await input.database.installmentAdjustment.create({
        data: {
          ...adjustment,
          installmentId: line.installmentId,
          effectiveDate: toDateOnly(input.date),
          createdById: input.staffUserId,
          updatedById: input.staffUserId,
        },
      });
    }
  }
}

/** Every fine and interest open on the payment date, cancelled when staff forgive them. */
function forgivenAdjustments(line: SettlementLine): ReturnType<typeof manualAdjustments> {
  const forgiven = line.punctuality?.forgivenChargesCents ?? 0;
  return [
    {
      type: "CORRECTION",
      amountCents: -forgiven,
      reason: REASONS.forgiven,
      chargeOnly: true,
    },
  ];
}

/** Fine and interest typed at the payment, recorded as charges with the rate they stood for. */
function manualAdjustments(line: SettlementLine): {
  type: "INTEREST" | "LATE_FEE" | "CORRECTION";
  amountCents: number;
  reason: string;
  chargeOnly: boolean;
  ratePct?: number | null;
  rateMonthlyPct?: number | null;
  rateBasisCents?: number | null;
  overdueDays?: number | null;
}[] {
  const charges = line.manualCharges;
  if (!charges) return [];
  const basis = {
    rateBasisCents: line.chargeBasis?.basisCents ?? null,
    overdueDays: line.chargeBasis?.overdueDays ?? null,
  };
  return [
    {
      type: "LATE_FEE",
      amountCents: charges.lateFeeCents,
      reason: REASONS.typedFee,
      chargeOnly: true,
      ...basis,
    },
    {
      type: "INTEREST",
      amountCents: charges.interestCents,
      reason: REASONS.typedInterest,
      chargeOnly: true,
      ratePct: charges.interestPct,
      rateMonthlyPct: charges.interestMonthlyPct,
      ...basis,
    },
    {
      // Contractual interest is still posted above, then cancelled here: the typed one replaces it.
      type: "CORRECTION",
      amountCents: -charges.replacedInterestCents,
      reason: REASONS.replaced,
      chargeOnly: true,
    },
  ];
}
