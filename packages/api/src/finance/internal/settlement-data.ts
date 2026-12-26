import type { Prisma } from "@lazuli/db";
import { createHash } from "node:crypto";
import type { ManualCharges } from "@lazuli/validators";
import {
  manualInterestCents,
  manualInterestRate,
  quoteSettlement,
  completedDiscountCents,
  settlementCorrections,
  settlementInterestDetails,
  saoPauloDateOnly,
  type SettlementInput,
  type SettlementQuote,
} from "@lazuli/domain";
import { badRequest } from "../../trpc/errors.js";
import {
  isBackdatedCorrection,
  lastFactDate,
  settlementHistory,
  settlementOn,
  settlementTerms,
  netCents,
  type SettlementHistory,
} from "./settlement-history.js";
import { dateBR, type FinanceDatabase, moneyBRL, toDateOnlyString } from "./shared.js";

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
/** What is already on the books after the payment date: a negotiation, another receipt. */
export type LaterFacts = {
  /** Date of the last of them. */
  through: string;
  /** What stays owed on the books after this payment and them; differs from the quote's own. */
  balanceCents: number;
  /** Punctuality discount that this payment completes together with later receipts, on `through`. */
  discountCents: number;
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
  const calculation: SettlementInput = {
    ...settlementOn(settlementHistory(item), date),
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
  const price = (receivedCents: number | undefined): PricedPayment => {
    const priced = chargedQuote({
      calculation: { ...calculation, receivedCents },
      facts: manualCharges ? manualChargeFacts(manualCharges, { date, now: input.now }) : [],
      charges: input.charges,
      at: { date, now: input.now },
    });
    return { ...priced, later: laterFacts({ item, date, now: input.now, ...priced }) };
  };
  const { quote, forgivenChargesCents, later } = fittingPayment(price, input);
  return {
    installmentId: item.id,
    payerId: item.order.contract?.payerId ?? item.order.payerId ?? "",
    version: createHash("sha256").update(JSON.stringify({ item, date })).digest("hex"),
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

type ChargeFact = { date: string; amountCents: number; recordedAt: string };

/**
 * Quotes the receipt with typed charges and, when staff opt in, the punctuality discount at any
 * date. Forgiving charges cancels every fine and interest still open on the payment date, typed or
 * contractual, with one more negative charge on top of the ones it cancels.
 */
function chargedQuote(input: {
  calculation: SettlementInput;
  facts: ChargeFact[];
  charges: ManualCharges | undefined;
  at: { date: string; now: Date };
}): { quote: SettlementQuote; facts: ChargeFact[]; forgivenChargesCents: number } {
  const withFacts = (facts: ChargeFact[]): SettlementInput => ({
    ...input.calculation,
    grantDiscountAnyDate: input.charges?.grantPunctualityDiscount === true,
    chargeAdjustments: [...(input.calculation.chargeAdjustments ?? []), ...facts],
  });
  const quote = quoteSettlement(withFacts(input.facts));
  const forgivenChargesCents = input.charges?.forgiveCharges ? quote.outstandingChargesCents : 0;
  if (forgivenChargesCents === 0) return { quote, facts: input.facts, forgivenChargesCents };
  const facts = [
    ...input.facts,
    {
      date: input.at.date,
      amountCents: -forgivenChargesCents,
      recordedAt: input.at.now.toISOString(),
    },
  ];
  return { quote: quoteSettlement(withFacts(facts)), facts, forgivenChargesCents };
}

type PricedPayment = ReturnType<typeof chargedQuote> & { later: LaterFacts | undefined };

/**
 * Money may never be left over once later facts are weighed. Without a typed amount the most that
 * fits is suggested; a typed one beyond it is refused with that limit and what stands in the way.
 */
function fittingPayment(
  price: (receivedCents: number | undefined) => PricedPayment,
  input: { item: SettlementItem; date: string; amountCents?: number | undefined },
): PricedPayment {
  const fits = (priced: PricedPayment): boolean => (priced.later?.balanceCents ?? 0) >= 0;
  const asked = price(input.amountCents);
  if (fits(asked)) return asked;
  let most = 0;
  let beyond = Math.min(asked.quote.receivedCents, asked.quote.settlementCents);
  while (beyond - most > 1) {
    const middle = Math.floor((most + beyond) / 2);
    if (fits(price(middle))) most = middle;
    else beyond = middle;
  }
  if (input.amountCents === undefined && most > 0) return price(most);
  throw badRequest(excessMessage(input, { most, through: asked.later?.through ?? input.date }));
}

function excessMessage(
  { item, date }: { item: SettlementItem; date: string },
  { most, through }: { most: number; through: string },
): string {
  const label = `Parcela ${item.sequenceNumber}`;
  const limit = `cabem no máximo ${moneyBRL(most)} com a data ${dateBR(date)}`;
  const receipts = item.allocations
    .map((row) => ({ cents: netCents(row), date: toDateOnlyString(row.paymentEntry.date) }))
    .filter((row) => row.cents > 0 && row.date > date)
    .toSorted((left, right) => left.date.localeCompare(right.date))
    .map((row) => `${moneyBRL(row.cents)} em ${dateBR(row.date)}`);
  if (receipts.length === 0)
    return most > 0
      ? `${label}: ${limit}, porque o valor da parcela diminuiu até ${dateBR(through)}. Informe até esse valor ou use uma data a partir de ${dateBR(through)}.`
      : `${label}: não há saldo para um pagamento em ${dateBR(date)}, porque o valor da parcela diminuiu até ${dateBR(through)}. Use uma data a partir de ${dateBR(through)}.`;
  const agreement = agreementAfter(item, date);
  const undo = agreement
    ? ` Se a negociação de ${dateBR(agreement)} não vale mais, desfaça-a depois do estorno.`
    : "";
  const already = `já há recebimento posterior de ${receipts.join(" e de ")}`;
  return most > 0
    ? `${label}: ${already}; ${limit}. Informe até esse valor, ou estorne o recebimento posterior e registre os pagamentos na ordem das datas.${undo}`
    : `${label}: ${already}, e não sobra saldo para outro pagamento em ${dateBR(date)}. Estorne o recebimento posterior, registre este e depois lance o outro de novo.${undo}`;
}

/** What a payment dated before facts already on the books leaves owed after them. */
function laterFacts(input: {
  item: SettlementItem;
  date: string;
  now: Date;
  quote: SettlementQuote;
  facts: ChargeFact[];
}): LaterFacts | undefined {
  const { item, date } = input;
  const recorded = settlementHistory(
    item,
    item.adjustments.filter((row) => !isBackdatedCorrection(row)),
  );
  const through = lastFactDate(recorded);
  if (through <= date) return undefined;
  const books = settlementOn(withPayment(recorded, input), through);
  const discountCents = completedDiscountCents(books);
  const { balanceCents } = settlementCorrections(books);
  return { through, balanceCents: balanceCents - discountCents, discountCents };
}

/** The books as they will be once this receipt and its own entries are recorded. */
function withPayment(
  history: SettlementHistory,
  input: { date: string; now: Date; quote: SettlementQuote; facts: ChargeFact[] },
): SettlementHistory {
  const { date, quote, facts } = input;
  const fact = (amountCents: number): ChargeFact => ({
    date,
    amountCents,
    recordedAt: input.now.toISOString(),
  });
  return {
    ...history,
    // Typing more than what is owed is refused on its own; it is not money left over by a date.
    payments: [...history.payments, fact(Math.min(quote.receivedCents, quote.settlementCents))],
    principalAdjustments: [...history.principalAdjustments, fact(-quote.discountCents)],
    chargeAdjustments: [...history.chargeAdjustments, ...facts],
    postedInterest: [...history.postedInterest, fact(quote.newInterestCents)],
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

function manualChargeFacts(
  charges: ManualChargeLine,
  at: { date: string; now: Date },
): ChargeFact[] {
  const recordedAt = at.now.toISOString();
  return [charges.lateFeeCents, charges.interestCents, -charges.replacedInterestCents]
    .filter((amountCents) => amountCents !== 0)
    .map((amountCents) => ({ date: at.date, amountCents, recordedAt }));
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
  assertNoLaterRefund(item, date);
}

/** A refund gave back what was received by then, so a payment cannot be slipped behind it. */
function assertNoLaterRefund(item: SettlementItem, date: string): void {
  const refund = item.allocations
    .flatMap((row) => row.reversals)
    .filter((line) => line.reversal.kind === "REFUND")
    .map((line) => ({
      cents: line.amountCents,
      date: toDateOnlyString(line.reversal.occurredOn),
    }))
    .toSorted((left, right) => left.date.localeCompare(right.date))
    .findLast((row) => row.date > date);
  if (refund)
    throw badRequest(
      `Parcela ${item.sequenceNumber}: há uma devolução de ${moneyBRL(refund.cents)} em ${dateBR(refund.date)}. Registre o pagamento com data a partir de ${dateBR(refund.date)}.`,
    );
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
