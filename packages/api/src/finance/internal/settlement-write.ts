import type { InstallmentAdjustment } from "@lazuli/db";
import type { SettlementLine } from "./settlement-data.js";
import { PUNCTUALITY_REASONS } from "./settlement-history.js";
import { badRequest } from "../../trpc/errors.js";
import { type FinanceDatabase, toDateOnly } from "./shared.js";

export function isReceivablePayment({ quote }: SettlementLine): boolean {
  return quote.receivedCents > 0 && quote.settlementCents > 0 && quote.remainingCents >= 0;
}

/** Names the charge as the payment form does; an identifier would say nothing to staff. */
export const unreceivablePayment = (charge: string): Error =>
  badRequest(`${charge}: o valor deve ser positivo e não pode passar do total a receber.`);

export async function persistSettlementAdjustments(input: {
  database: FinanceDatabase;
  staffUserId: string;
  date: string;
  lines: SettlementLine[];
}): Promise<void> {
  for (const line of input.lines) {
    const completed = line.later?.discount;
    if (completed)
      await input.database.installmentAdjustment.create({
        data: {
          installmentId: line.installmentId,
          type: "DISCOUNT",
          role: "RECEIPT_PUNCTUALITY",
          amountCents: -completed.amountCents,
          reason: completed.granted ? PUNCTUALITY_REASONS.granted : PUNCTUALITY_REASONS.onTime,
          effectiveDate: toDateOnly(completed.date),
          createdById: input.staffUserId,
          updatedById: input.staffUserId,
        },
      });
    const adjustments = [
      {
        type: "INTEREST" as const,
        role: "RECEIPT_INTEREST" as const,
        amountCents: line.quote.newInterestCents,
        reason: "Juros contratuais",
      },
      {
        type: "DISCOUNT" as const,
        role: "RECEIPT_PUNCTUALITY" as const,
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
      role: "RECEIPT_FORGIVENESS",
      amountCents: -(line.forgivenChargesCents ?? 0),
      reason: line.punctualityGranted
        ? "Encargos perdoados com o desconto de pontualidade"
        : "Encargos perdoados no recebimento",
      chargeOnly: true,
    },
  ];
}

/** Fine and interest typed at the payment, recorded as charges with the rate they stood for. */
function manualAdjustments(line: SettlementLine): {
  type: "INTEREST" | "LATE_FEE" | "CORRECTION";
  role: NonNullable<InstallmentAdjustment["role"]>;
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
      role: "RECEIPT_LATE_FEE",
      amountCents: charges.lateFeeCents,
      reason: "Multa informada no recebimento",
      chargeOnly: true,
      ...basis,
    },
    {
      type: "INTEREST",
      role: "RECEIPT_TYPED_INTEREST",
      amountCents: charges.interestCents,
      reason: "Juros informados no recebimento",
      chargeOnly: true,
      ratePct: charges.interestPct,
      rateMonthlyPct: charges.interestMonthlyPct,
      ...basis,
    },
    {
      // Contractual interest is still posted above, then cancelled here: the typed one replaces it, zero too.
      type: "CORRECTION",
      role: "RECEIPT_REPLACED_INTEREST",
      amountCents: -charges.replacedInterestCents,
      reason:
        charges.interestCents > 0
          ? "Juros contratuais substituídos pelos juros informados"
          : "Juros contratuais dispensados no recebimento",
      chargeOnly: true,
    },
  ];
}
