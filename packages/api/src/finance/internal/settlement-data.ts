import type { Prisma } from "@lazuli/db";
import { createHash } from "node:crypto";
import type { ManualCharges } from "@lazuli/validators";
import {
  fitReceipt,
  manualInterestCents,
  manualInterestRate,
  quoteSettlement,
  settlementKnownOn,
  settlementInterestDetails,
  saoPauloDateOnly,
  type LaterFacts,
  type ReceiptChoice,
  type SettlementInput,
  type SettlementQuote,
} from "@lazuli/domain";
import { badRequest } from "../../trpc/errors.js";
import { withoutLeftovers } from "./canceled-leftovers.js";
import { isPunctualityDiscount, settlementHistory, settlementTerms } from "./settlement-history.js";
import { refusedPayment } from "./settlement-later.js";
import { type FinanceDatabase, toDateOnlyString } from "./shared.js";

const settlementInclude = {
  plannedPaymentMethod: { select: { allowsExternalInstallments: true } },
  agreements: {
    where: { deletedAt: null },
    orderBy: [{ effectiveDate: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  },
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
/** Everything on the books, also what a receipt cancelled just now is about to take with it. */
export async function loadRecordedItems(
  database: Pick<FinanceDatabase, "installment">,
  ids: string[],
): Promise<SettlementItem[]> {
  return database.installment.findMany({
    where: { id: { in: ids } },
    include: settlementInclude,
  });
}
export async function loadSettlementItems(
  database: Pick<FinanceDatabase, "installment">,
  ids: string[],
): Promise<SettlementItem[]> {
  const items = await loadRecordedItems(database, ids);
  return items.map((item) => ({
    ...item,
    adjustments: withoutLeftovers(item.adjustments, item.allocations),
  }));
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
export type SettlementLine = {
  installmentId: string;
  payerId: string;
  version: string;
  quote: SettlementQuote;
  /** Always set by `settlementLine`; optional so hand-built lines in tests stay valid. */
  chargeBasis?: ChargeBasis;
  manualCharges?: ManualChargeLine;
  /** Staff granted the punctuality discount outside its normal rule. */
  punctualityGranted?: true;
  /** Every fine and interest forgiven on this payment, with or without the discount. */
  forgivenChargesCents?: number;
  later?: LaterFacts;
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

/** To which registration it belongs changes nothing in the money, so it refuses no preview. */
const versionOf = (item: SettlementItem, date: string): string =>
  createHash("sha256")
    .update(
      JSON.stringify({ item, date }, (key, value: Prisma.JsonValue) =>
        key === "registrationId" ? undefined : value,
      ),
    )
    .digest("hex");

const payerIdOf = ({ order }: SettlementItem): string =>
  order.contract?.payerId ?? order.payerId ?? "";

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
  const history = settlementHistory(item);
  const calculation: SettlementInput = {
    ...settlementKnownOn(history, date),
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
  const { priced, refusal } = fitReceipt({
    history,
    date,
    amountCents: input.amountCents,
    choice: receiptChoice(input.charges, chargeBasis),
    recordedAt: input.now.toISOString(),
  });
  if (refusal) throw refusedPayment({ item, date }, refusal);
  const { quote, forgivenChargesCents, later } = priced;
  return {
    installmentId: item.id,
    payerId: payerIdOf(item),
    version: versionOf(item, date),
    quote,
    chargeBasis,
    ...(manualCharges ? { manualCharges } : {}),
    ...(input.charges?.grantPunctualityDiscount ? { punctualityGranted: true as const } : {}),
    ...(forgivenChargesCents > 0 ? { forgivenChargesCents } : {}),
    ...(later ? { later } : {}),
    ...(quote.newInterestCents > 0
      ? { interestDetails: settlementInterestDetails(calculation) }
      : {}),
    ...materialReceipt(item),
  };
}

function receiptChoice(
  charges: ManualCharges | undefined,
  basis: ChargeBasis,
): ReceiptChoice | undefined {
  if (!charges) return undefined;
  return {
    lateFeeCents: charges.lateFeeCents,
    interestCents: typedInterestCents(charges, basis) ?? undefined,
    grantsPunctuality: charges.grantPunctualityDiscount,
    forgivesCharges: charges.forgiveCharges,
  };
}

/** A punctuality discount already on the books, on time or granted, is never granted again. */
function assertDiscountNotGranted(item: SettlementItem, charges: ManualCharges | undefined): void {
  if (!charges?.grantPunctualityDiscount) return;
  if (item.adjustments.some((row) => isPunctualityDiscount(row)))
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
  // Nothing typed keeps the contractual interest; a typed zero replaces it with none.
  const replacedInterestCents = interestCents === null ? 0 : basis.contractInterestCents;
  if (lateFeeCents === 0 && !interestCents && replacedInterestCents === 0) return undefined;
  if (!interestCents)
    return {
      lateFeeCents,
      interestCents: 0,
      interestPct: null,
      interestMonthlyPct: null,
      replacedInterestCents,
    };
  return {
    lateFeeCents,
    interestCents,
    ...typedInterestRate({ interestCents, typedPct: charges.interestPct, basis }),
    replacedInterestCents,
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

/** A typed percentage becomes cents over the balance it is shown against; null when not typed. */
function typedInterestCents(charges: ManualCharges, basis: ChargeBasis): number | null {
  if (charges.interestCents !== undefined) return charges.interestCents;
  if (charges.interestPct === undefined) return null;
  return manualInterestCents({ pct: charges.interestPct, basisCents: basis.basisCents });
}

/** The negotiation in force that happened after a date, if any: the one staff may undo. */
export function agreementAfter(item: SettlementItem, date: string): string | null {
  const dates = item.agreements.map((row) => toDateOnlyString(row.effectiveDate));
  return dates.findLast((agreed) => agreed > date) ?? null;
}

function validateSettlementItem(input: { item: SettlementItem; date: string; now: Date }): void {
  const { item, date } = input;
  const invalid = item.deletedAt || item.waivedAt || item.order.cancelledAt || item.order.deletedAt;
  if (invalid) throw badRequest(`Parcela ${item.sequenceNumber}: indisponível para pagamento.`);
  if (date > saoPauloDateOnly(input.now)) throw badRequest("Data futura não é permitida.");
  if (item.order.contract?.deletedAt) throw badRequest("Contrato indisponível para pagamento.");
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
