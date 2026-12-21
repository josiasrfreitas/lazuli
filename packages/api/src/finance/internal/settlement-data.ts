import type { Prisma } from "@lazuli/db";
import { createHash } from "node:crypto";
import type { ManualCharges } from "@lazuli/validators";
import {
  manualInterestCents,
  manualInterestRate,
  quoteSettlement,
  settlementInterestDetails,
  saoPauloDateOnly,
  type SettlementInput,
  type SettlementQuote,
} from "@lazuli/domain";
import { badRequest } from "../../trpc/errors.js";
import { type FinanceDatabase, toDateOnlyString } from "./shared.js";

const settlementInclude = {
  plannedPaymentMethod: { select: { allowsExternalInstallments: true } },
  agreements: { orderBy: [{ effectiveDate: "asc" }, { createdAt: "asc" }, { id: "asc" }] },
  order: { include: { contract: true, material: true } },
  adjustments: { where: { deletedAt: null }, orderBy: { id: "asc" } },
  allocations: {
    where: { deletedAt: null, paymentEntry: { deletedAt: null } },
    include: {
      paymentEntry: true,
      reversals: {
        where: { deletedAt: null, reversal: { deletedAt: null } },
        include: { reversal: { select: { kind: true, occurredOn: true, createdAt: true } } },
      },
    },
    orderBy: { id: "asc" },
  },
} satisfies Prisma.InstallmentInclude;
export type SettlementItem = Prisma.InstallmentGetPayload<{ include: typeof settlementInclude }>;
export async function loadSettlementItems(
  database: Pick<FinanceDatabase, "installment">,
  ids: string[],
): Promise<SettlementItem[]> {
  return database.installment.findMany({
    where: { id: { in: ids } },
    include: settlementInclude,
  });
}
/** What a typed fine and interest are measured against, before they are added. */
export type ChargeBasis = {
  /** Open balance on the payment date, before interest of this payment. */
  basisCents: number;
  overdueDays: number;
  /** Contractual interest that typed interest replaces. */
  contractInterestCents: number;
  /** Punctuality discount staff may grant on this payment, whatever the date; 0 when none. */
  punctualityDiscountCents?: number;
};
/** Fine and interest typed for this payment, as they will be recorded. */
export type ManualChargeLine = {
  lateFeeCents: number;
  interestCents: number;
  interestPct: number | null;
  interestMonthlyPct: number | null;
  replacedInterestCents: number;
};
/** The punctuality discount granted at staff's request, and the charges forgiven with it. */
export type PunctualityOverride = { forgivenChargesCents: number };
export type SettlementLine = {
  installmentId: string;
  payerId: string;
  version: string;
  quote: SettlementQuote;
  /** Always set by `settlementLine`; optional so hand-built lines in tests stay valid. */
  chargeBasis?: ChargeBasis;
  manualCharges?: ManualChargeLine;
  /** Set when staff granted the punctuality discount outside its normal rule. */
  punctuality?: PunctualityOverride;
  interestDetails?: ReturnType<typeof settlementInterestDetails>;
  materialReceipt?: {
    name: string;
    chargedCents: number;
    feeCents: number;
    netCents: number;
    /** What was agreed when the receivable was planned; the actual payment may differ. */
    plannedMethod?: string;
    plannedExternalInstallments?: number;
  };
};

export function settlementLine(input: {
  item: SettlementItem;
  date: string;
  amountCents?: number | undefined;
  charges?: ManualCharges | undefined;
  now: Date;
}): SettlementLine {
  const { item, date } = input;
  validateSettlementItem(input);
  assertDiscountNotGranted(item, input.charges);
  const contract = item.order.kind === "TUITION" ? item.order.contract : null;
  const calculation: SettlementInput = {
    nominalCents: item.amountCents,
    terms: settlementTerms(item),
    payments: item.allocations.map((row) => ({
      sourceId: row.id,
      date: toDateOnlyString(row.paymentEntry.date),
      amountCents:
        row.amountCents -
        row.reversals
          .filter((line) => line.reversal.kind === "CANCELLATION")
          .reduce((sum, line) => sum + line.amountCents, 0),
      recordedAt: row.paymentEntry.createdAt.toISOString(),
    })),
    refunds: item.allocations.flatMap((row) =>
      row.reversals
        .filter((line) => line.reversal.kind === "REFUND")
        .map((line) => ({
          sourceId: row.id,
          date: toDateOnlyString(line.reversal.occurredOn),
          amountCents: line.amountCents,
          recordedAt: line.reversal.createdAt.toISOString(),
        })),
    ),
    ...settlementFacts(item),
    // Interest typed at a payment is a plain charge; only contractual interest is "posted".
    postedInterestCents: item.adjustments
      .filter((row) => contract && row.type === "INTEREST" && !row.chargeOnly)
      .reduce((sum, row) => sum + row.amountCents, 0),
    effectiveDate: date,
    receivedCents: input.amountCents,
  };
  const baseline = quoteSettlement({ ...calculation, receivedCents: undefined });
  const chargeBasis: ChargeBasis = {
    basisCents: Math.max(0, baseline.balanceCents),
    overdueDays: overdueDays(settlementTerms(item).dueDate, date),
    contractInterestCents: baseline.newInterestCents,
    punctualityDiscountCents: quoteSettlement({
      ...calculation,
      receivedCents: undefined,
      grantDiscountAnyDate: true,
    }).discountCents,
  };
  const manualCharges = manualChargeLine(input.charges, chargeBasis);
  const { quote, punctuality } = chargedQuote({
    calculation,
    facts: manualCharges ? manualChargeFacts(manualCharges, { date, now: input.now }) : [],
    charges: input.charges,
    at: { date, now: input.now },
  });
  return {
    installmentId: item.id,
    payerId: item.order.contract?.payerId ?? item.order.payerId ?? "",
    version: createHash("sha256").update(JSON.stringify({ item, date })).digest("hex"),
    quote,
    chargeBasis,
    ...(manualCharges ? { manualCharges } : {}),
    ...(punctuality ? { punctuality } : {}),
    ...(quote.newInterestCents > 0
      ? { interestDetails: settlementInterestDetails(calculation) }
      : {}),
    ...materialReceipt(item),
  };
}

/**
 * Quotes the receipt with typed charges and, when staff opt in, the punctuality discount at any
 * date. Forgiving charges cancels every fine and interest still open on the payment date, typed or
 * contractual, with one more negative charge on top of the ones it cancels.
 */
function chargedQuote(input: {
  calculation: SettlementInput;
  facts: { date: string; amountCents: number; recordedAt: string }[];
  charges: ManualCharges | undefined;
  at: { date: string; now: Date };
}): { quote: SettlementQuote; punctuality?: PunctualityOverride } {
  const grant = input.charges?.grantPunctualityDiscount === true;
  const withFacts = (facts: typeof input.facts): SettlementInput => ({
    ...input.calculation,
    grantDiscountAnyDate: grant,
    chargeAdjustments: [...(input.calculation.chargeAdjustments ?? []), ...facts],
  });
  const quote = quoteSettlement(withFacts(input.facts));
  if (!grant) return { quote };
  const forgivenChargesCents = input.charges?.forgiveCharges ? quote.outstandingChargesCents : 0;
  if (forgivenChargesCents === 0) return { quote, punctuality: { forgivenChargesCents } };
  const forgiven = {
    date: input.at.date,
    amountCents: -forgivenChargesCents,
    recordedAt: input.at.now.toISOString(),
  };
  return {
    quote: quoteSettlement(withFacts([...input.facts, forgiven])),
    punctuality: { forgivenChargesCents },
  };
}

export const PUNCTUALITY_REASONS = {
  onTime: "Pontualidade contratual",
  granted: "Desconto de pontualidade concedido fora do prazo",
} as const;

/** A punctuality discount already on the books, on time or granted, is never granted again. */
function assertDiscountNotGranted(item: SettlementItem, charges: ManualCharges | undefined): void {
  if (!charges?.grantPunctualityDiscount) return;
  const reasons: string[] = Object.values(PUNCTUALITY_REASONS);
  if (item.adjustments.some((row) => row.type === "DISCOUNT" && reasons.includes(row.reason ?? "")))
    throw badRequest(`Parcela ${item.sequenceNumber}: desconto de pontualidade já concedido.`);
}

const MILLISECONDS_PER_DAY = 86_400_000;
function overdueDays(dueDate: string, date: string): number {
  return Math.max(0, Math.round((Date.parse(date) - Date.parse(dueDate)) / MILLISECONDS_PER_DAY));
}

/**
 * Typed interest replaces the contractual interest of this payment instead of adding to it, so a
 * receipt never charges interest twice; a typed fine always adds.
 */
function manualChargeLine(
  charges: ManualCharges | undefined,
  basis: ChargeBasis,
): ManualChargeLine | undefined {
  if (!charges) return undefined;
  const lateFeeCents = charges.lateFeeCents ?? 0;
  const interestCents = typedInterestCents(charges, basis);
  if (lateFeeCents === 0 && interestCents === 0) return undefined;
  if (interestCents === 0)
    return {
      lateFeeCents,
      interestCents,
      interestPct: null,
      interestMonthlyPct: null,
      replacedInterestCents: 0,
    };
  return {
    lateFeeCents,
    interestCents,
    ...typedInterestRate({ interestCents, typedPct: charges.interestPct, basis }),
    replacedInterestCents: basis.contractInterestCents,
  };
}

/** The rate stored with typed interest: the one typed, or the one the amount stands for. */
function typedInterestRate(input: {
  interestCents: number;
  typedPct: number | undefined;
  basis: ChargeBasis;
}): Pick<ManualChargeLine, "interestPct" | "interestMonthlyPct"> {
  const rate = manualInterestRate({
    interestCents: input.interestCents,
    basisCents: input.basis.basisCents,
    overdueDays: input.basis.overdueDays,
  });
  return {
    interestPct: input.typedPct ?? rate?.pct ?? null,
    interestMonthlyPct: rate?.monthlyPct ?? null,
  };
}

/** A typed percentage becomes cents over the same balance it is shown against. */
function typedInterestCents(charges: ManualCharges, basis: ChargeBasis): number {
  if (charges.interestCents !== undefined) return charges.interestCents;
  return manualInterestCents({ pct: charges.interestPct ?? 0, basisCents: basis.basisCents });
}

function manualChargeFacts(
  charges: ManualChargeLine,
  at: { date: string; now: Date },
): { date: string; amountCents: number; recordedAt: string }[] {
  const recordedAt = at.now.toISOString();
  return [charges.lateFeeCents, charges.interestCents, -charges.replacedInterestCents]
    .filter((amountCents) => amountCents !== 0)
    .map((amountCents) => ({ date: at.date, amountCents, recordedAt }));
}

function settlementFacts(
  item: SettlementItem,
): Pick<
  import("@lazuli/domain").SettlementInput,
  "principalAdjustments" | "suspensions" | "chargeAdjustments"
> {
  const contract = item.order.kind === "TUITION" ? item.order.contract : null;
  return {
    principalAdjustments: item.adjustments
      .filter((row) => row.type !== "INTEREST" && row.type !== "LATE_FEE" && !row.chargeOnly)
      .map((row) => ({
        date: row.effectiveDate
          ? toDateOnlyString(row.effectiveDate)
          : saoPauloDateOnly(row.createdAt),
        amountCents: row.amountCents,
        recordedAt: row.createdAt.toISOString(),
      })),
    suspensions: item.agreements.flatMap((row) =>
      row.newDueDate === null
        ? []
        : [
            {
              date: toDateOnlyString(row.effectiveDate),
              recordedAt: row.createdAt.toISOString(),
              newDueDate: toDateOnlyString(row.newDueDate),
            },
          ],
    ),
    chargeAdjustments: item.adjustments
      .filter(
        (row) =>
          row.chargeOnly || row.type === "LATE_FEE" || (!contract && row.type === "INTEREST"),
      )
      .map((row) => ({
        date: row.effectiveDate
          ? toDateOnlyString(row.effectiveDate)
          : saoPauloDateOnly(row.createdAt),
        amountCents: row.amountCents,
        recordedAt: row.createdAt.toISOString(),
      })),
  };
}

function validateSettlementItem(input: { item: SettlementItem; date: string; now: Date }): void {
  const { item, date } = input;
  const invalid = item.deletedAt || item.waivedAt || item.order.cancelledAt || item.order.deletedAt;
  if (invalid) throw badRequest(`Parcela ${item.sequenceNumber}: indisponível para pagamento.`);
  if (date > saoPauloDateOnly(input.now)) throw badRequest("Data futura não é permitida.");
  const laterPayment = item.allocations.some(
    (row) => toDateOnlyString(row.paymentEntry.date) > date,
  );
  const laterRefund = item.allocations.some((row) =>
    row.reversals.some(
      (line) =>
        line.reversal.kind === "REFUND" && toDateOnlyString(line.reversal.occurredOn) > date,
    ),
  );
  const laterAdjustment = item.adjustments.some(
    (row) =>
      (row.effectiveDate ? toDateOnlyString(row.effectiveDate) : saoPauloDateOnly(row.createdAt)) >
      date,
  );
  const laterAgreement = item.agreements.some((row) => toDateOnlyString(row.effectiveDate) > date);
  if (laterPayment || laterRefund || laterAdjustment || laterAgreement)
    throw badRequest(`Parcela ${item.sequenceNumber}: data anterior a fato já efetivado.`);
  assertContractRates(item);
}

function assertContractRates(item: SettlementItem): void {
  if (item.order.contract?.deletedAt) throw badRequest("Contrato indisponível para pagamento.");
  if (
    item.order.contract &&
    (item.order.contract.punctualityDiscountPct === null ||
      item.order.contract.interestRatePctMonthly === null)
  ) {
    throw badRequest("Contrato sem condições de juros definidas.");
  }
}

function settlementTerms(item: SettlementItem): {
  dueDate: string;
  monthlyPct: number;
  discountPct: number;
} {
  const contract = item.order.kind === "TUITION" ? item.order.contract : null;
  if (!contract)
    return {
      dueDate: toDateOnlyString(item.agreements[0]?.previousDueDate ?? item.dueDate),
      monthlyPct: 0,
      discountPct: 0,
    };
  return {
    dueDate: toDateOnlyString(item.agreements[0]?.previousDueDate ?? item.dueDate),
    monthlyPct: decimalRate(contract.interestRatePctMonthly),
    discountPct: decimalRate(contract.punctualityDiscountPct),
  };
}

function decimalRate(value: Prisma.Decimal | null): number {
  return value?.toNumber() ?? 0;
}

function materialReceipt(item: SettlementItem): Pick<SettlementLine, "materialReceipt"> {
  const material = item.order.material;
  if (material === null || material.chargedAmountCents === null) return {};
  return {
    materialReceipt: {
      name: material.name,
      // A planned line (with or without a method) is its own receipt; older sales are one receipt.
      chargedCents: isPlannedLine(item)
        ? item.amountCents + (item.plannedCardFeeCents ?? 0)
        : material.chargedAmountCents,
      feeCents: item.plannedCardFeeCents ?? material.cardFeeCents ?? 0,
      netCents: item.amountCents,
      ...(item.plannedMethod && {
        plannedMethod: item.plannedMethod,
        plannedExternalInstallments: item.plannedExternalInstallments ?? 1,
      }),
    },
  };
}

/** Planned lines always record their card installments, even when the method is left open. */
function isPlannedLine(item: {
  plannedMethod?: string | null;
  plannedExternalInstallments?: number | null;
}): boolean {
  return Boolean(item.plannedMethod) || typeof item.plannedExternalInstallments === "number";
}
