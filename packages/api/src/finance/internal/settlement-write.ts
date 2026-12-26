import { PUNCTUALITY_REASONS, type SettlementLine } from "./settlement-data.js";
import { badRequest } from "../../trpc/errors.js";
import { type FinanceDatabase, toDateOnly } from "./shared.js";

/** Entries chosen for one receipt; they go with it when it is cancelled. */
export const RECEIPT_CHARGE_REASONS = {
  lateFee: "Multa informada no recebimento",
  interest: "Juros informados no recebimento",
  replacedInterest: "Juros contratuais substituídos pelos juros informados",
  waivedInterest: "Juros contratuais dispensados no recebimento",
  forgivenWithDiscount: "Encargos perdoados com o desconto de pontualidade",
  forgiven: "Encargos perdoados no recebimento",
} as const;

const CONTRACT_INTEREST = "Juros contratuais";
/** Everything a payment writes with itself; nothing else links those entries to it. */
export const PAYMENT_REASONS: ReadonlySet<string> = new Set([
  CONTRACT_INTEREST,
  ...Object.values(RECEIPT_CHARGE_REASONS),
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
    if (line.later && line.later.discountCents > 0)
      await input.database.installmentAdjustment.create({
        data: {
          installmentId: line.installmentId,
          type: "DISCOUNT",
          amountCents: -line.later.discountCents,
          reason: PUNCTUALITY_REASONS.onTime,
          effectiveDate: toDateOnly(line.later.through),
          createdById: input.staffUserId,
          updatedById: input.staffUserId,
        },
      });
    const adjustments = [
      {
        type: "INTEREST" as const,
        amountCents: line.quote.newInterestCents,
        reason: CONTRACT_INTEREST,
      },
      {
        type: "DISCOUNT" as const,
        amountCents: -line.quote.discountCents,
        reason: line.punctualityGranted ? PUNCTUALITY_REASONS.granted : PUNCTUALITY_REASONS.onTime,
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
  return [
    {
      type: "CORRECTION",
      amountCents: -(line.forgivenChargesCents ?? 0),
      reason: line.punctualityGranted
        ? RECEIPT_CHARGE_REASONS.forgivenWithDiscount
        : RECEIPT_CHARGE_REASONS.forgiven,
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
      reason: RECEIPT_CHARGE_REASONS.lateFee,
      chargeOnly: true,
      ...basis,
    },
    {
      type: "INTEREST",
      amountCents: charges.interestCents,
      reason: RECEIPT_CHARGE_REASONS.interest,
      chargeOnly: true,
      ratePct: charges.interestPct,
      rateMonthlyPct: charges.interestMonthlyPct,
      ...basis,
    },
    {
      // Contractual interest is still posted above, then cancelled here: the typed one replaces it, zero too.
      type: "CORRECTION",
      amountCents: -charges.replacedInterestCents,
      reason:
        charges.interestCents > 0
          ? RECEIPT_CHARGE_REASONS.replacedInterest
          : RECEIPT_CHARGE_REASONS.waivedInterest,
      chargeOnly: true,
    },
  ];
}
