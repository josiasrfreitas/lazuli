import { priceAfterDiscountCents } from "./monthly-contract.js";

export const INITIAL_MATERIAL_PRICING = {
  childMaterialCashPriceCents: 66_420,
  adultMaterialCashPriceCents: 73_440,
  childMaterialInstallments: 6,
  childMaterialInstallmentCents: 12_300,
  adultMaterialInstallments: 6,
  adultMaterialInstallmentCents: 13_600,
  materialCardFeePct: 10,
} as const;

const PERCENT_PRECISION = 10_000;
const PERCENT_BASE = 100;
const FULL_PERCENT = PERCENT_BASE * PERCENT_PRECISION;
const ROUNDING_DIVISOR = 2n;
const MAX_CENTS = 2_147_483_647;
type MaterialTerms = { installments: number; installmentCents: number; cardFeePct: number };
type MaterialQuote = {
  installments: number;
  installmentCents: number;
  totalCents: number;
  cashCents: number;
};

export type MaterialFinalPriceQuote = { cashCents: number; totalCents: number };

/** The cash price is final; card fees are added to the customer's card total. */
export function materialFinalPriceQuote(input: {
  cashCents: number;
  cardFeePct: number;
}): MaterialFinalPriceQuote {
  const { cashCents, cardFeePct } = input;
  const feeUnits = Math.round(cardFeePct * PERCENT_PRECISION);
  if (
    !Number.isInteger(cashCents) ||
    cashCents < 0 ||
    cashCents > MAX_CENTS ||
    !validFee(cardFeePct, feeUnits) ||
    cardFeePct >= PERCENT_BASE ||
    cardReceivableCents(MAX_CENTS, feeUnits) < cashCents
  )
    throw new Error("Informe um preço à vista e uma taxa de cartão válidos.");
  let low = cashCents;
  let high = MAX_CENTS;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (cardReceivableCents(middle, feeUnits) >= cashCents) high = middle;
    else low = middle + 1;
  }
  return { cashCents, totalCents: low };
}

/** Who bears what the card operator keeps: the buyer, on top of the price, or the school. */
export const CARD_FEE_BEARERS = ["STUDENT", "SCHOOL"] as const;
export type CardFeeBearer = (typeof CARD_FEE_BEARERS)[number];

/** Use the booked fee, including any rounding from the card slip. */
export function schoolReceiptCents(input: {
  amountCents: number;
  cardFeeCents: number;
  cardFeeBearer: CardFeeBearer | null;
}): number {
  return input.amountCents - (input.cardFeeBearer === "SCHOOL" ? input.cardFeeCents : 0);
}

/**
 * The operator keeps a percentage of whatever goes on the card. When the student bears it the card
 * total grows until the school is left with the whole price; when the school does, the student pays
 * the price and the fee is the school's cost.
 */
export function cardFeeQuote(input: {
  priceCents: number;
  cardFeePct: number;
  bearer: CardFeeBearer;
}): { feeCents: number; chargedCents: number; schoolCents: number } {
  const { priceCents, cardFeePct, bearer } = input;
  const { totalCents } = materialFinalPriceQuote({ cashCents: priceCents, cardFeePct });
  const chargedCents = bearer === "STUDENT" ? totalCents : priceCents;
  const feeCents =
    bearer === "STUDENT"
      ? chargedCents - priceCents
      : chargedCents - cardReceivableCents(priceCents, Math.round(cardFeePct * PERCENT_PRECISION));
  const schoolCents = schoolReceiptCents({
    amountCents: priceCents,
    cardFeeCents: feeCents,
    cardFeeBearer: bearer,
  });
  return { feeCents, chargedCents, schoolCents };
}

/**
 * Two directions, one fee: from the price, or from the total on the card slip. Rounding can leave
 * them a cent apart, and then the slip is right, because it is what the student paid.
 */
export function isCardFee(input: {
  priceCents: number;
  cardFeePct: number;
  bearer: CardFeeBearer;
  feeCents: number;
}): boolean {
  const { feeCents, ...quote } = input;
  if (cardFeeQuote(quote).feeCents === feeCents) return true;
  if (quote.bearer === "SCHOOL" || feeCents < 0) return false;
  const slip = { ...quote, priceCents: quote.priceCents + feeCents, bearer: "SCHOOL" as const };
  return cardFeeQuote(slip).schoolCents === quote.priceCents;
}

/** The share of the fee that goes back with books returned so far; everything back returns it all. */
export function reversedCardFeeCents(input: {
  feeCents: number;
  booksCents: number;
  reversedCents: number;
}): number {
  const { feeCents, booksCents, reversedCents } = input;
  if (booksCents <= 0) return 0;
  const books = BigInt(booksCents);
  const share = (BigInt(feeCents) * BigInt(reversedCents) + books / ROUNDING_DIVISOR) / books;
  return Math.min(feeCents, Number(share));
}

function cardReceivableCents(totalCents: number, feeUnits: number): number {
  const base = BigInt(FULL_PERCENT);
  const feeCents = (BigInt(totalCents) * BigInt(feeUnits) + base / ROUNDING_DIVISOR) / base;
  return totalCents - Number(feeCents);
}

export function materialFinalSaleQuote(input: {
  quote: MaterialFinalPriceQuote;
  payment: "CASH" | "INSTALLMENTS";
  scholarshipPct: number;
  cardFeePct: number;
  priceOverrideCents?: number | undefined;
}): { chargedCents: number; receivableCents: number; feeCents: number } {
  const { quote, payment, scholarshipPct, cardFeePct, priceOverrideCents } = input;
  if (priceOverrideCents !== undefined && !validPriceOverride(priceOverrideCents))
    throw new Error("Informe um valor de material maior que zero.");
  if (!Number.isFinite(scholarshipPct) || scholarshipPct < 0 || scholarshipPct > PERCENT_BASE)
    throw new Error("Informe um percentual de bolsa entre 0 e 100.");
  const receivableCents = priceAfterDiscountCents(
    priceOverrideCents ?? quote.cashCents,
    scholarshipPct,
  );
  if (scholarshipPct < PERCENT_BASE && receivableCents < 1)
    throw new Error("A bolsa parcial deve manter um valor de pelo menos um centavo.");
  const chargedCents =
    payment === "CASH"
      ? receivableCents
      : materialFinalPriceQuote({ cashCents: receivableCents, cardFeePct }).totalCents;
  return { chargedCents, receivableCents, feeCents: chargedCents - receivableCents };
}

/** The buyer's installments divide the acquisition total, independently of the book price. */
export function materialInstallmentPlan(
  totalCents: number,
  installmentCount: number,
): {
  installmentCount: number;
  installmentCents: number;
  lastInstallmentCents: number;
} {
  if (
    !Number.isInteger(totalCents) ||
    totalCents < 0 ||
    totalCents > MAX_CENTS ||
    !Number.isInteger(installmentCount) ||
    installmentCount < 1 ||
    installmentCount > Math.max(1, totalCents)
  ) {
    throw new Error(
      "Informe uma quantidade de parcelas que mantenha pelo menos R$ 0,01 por parcela.",
    );
  }
  const installmentCents = Math.floor(totalCents / installmentCount);
  return {
    installmentCount,
    installmentCents,
    lastInstallmentCents: totalCents - installmentCents * (installmentCount - 1),
  };
}

/** The agreed card total includes the global fee; the school receives the cash price once. */
export function materialPriceQuote({
  installments,
  installmentCents,
  cardFeePct,
}: MaterialTerms): MaterialQuote {
  const totalCents = installments * installmentCents;
  const feeUnits = Math.round(cardFeePct * PERCENT_PRECISION);
  if (
    !validAmounts({ installments, installmentCents, totalCents }) ||
    !validFee(cardFeePct, feeUnits)
  ) {
    throw new Error("Invalid material pricing terms");
  }
  const numerator = BigInt(totalCents) * BigInt(FULL_PERCENT - feeUnits);
  const cashCents = Number((numerator + BigInt(FULL_PERCENT / 2)) / BigInt(FULL_PERCENT));
  return { installments, installmentCents, totalCents, cashCents };
}

function validAmounts(input: Omit<MaterialTerms, "cardFeePct"> & { totalCents: number }): boolean {
  return (
    Number.isInteger(input.installments) &&
    input.installments >= 1 &&
    input.installments <= MAX_CENTS &&
    Number.isInteger(input.installmentCents) &&
    input.installmentCents >= 0 &&
    Number.isSafeInteger(input.totalCents) &&
    input.totalCents <= MAX_CENTS
  );
}
function validFee(cardFeePct: number, feeUnits: number): boolean {
  return (
    Number.isFinite(cardFeePct) &&
    cardFeePct >= 0 &&
    cardFeePct <= PERCENT_BASE &&
    Math.abs(feeUnits / PERCENT_PRECISION - cardFeePct) <= Number.EPSILON
  );
}

/** Apply the scholarship before card fees; cash keeps its own quoted base. */
export function materialScholarshipQuote(input: {
  quote: MaterialQuote;
  payment: "CASH" | "INSTALLMENTS";
  scholarshipPct: number;
  cardFeePct: number;
  priceOverrideCents?: number | undefined;
}): { chargedCents: number; receivableCents: number; feeCents: number; installmentCents: number } {
  const { quote, payment, scholarshipPct, cardFeePct, priceOverrideCents } = input;
  if (priceOverrideCents !== undefined && !validPriceOverride(priceOverrideCents))
    throw new Error("Informe um valor de material maior que zero.");
  if (!Number.isFinite(scholarshipPct) || scholarshipPct < 0 || scholarshipPct > PERCENT_BASE)
    throw new Error("Informe um percentual de bolsa entre 0 e 100.");
  const installmentCents = priceAfterDiscountCents(quote.installmentCents, scholarshipPct);
  const chargedCents = materialChargedCents(input, installmentCents);
  const receivableCents =
    payment === "CASH" ? chargedCents : priceAfterDiscountCents(chargedCents, cardFeePct);
  if (scholarshipPct < PERCENT_BASE && (chargedCents < 1 || receivableCents < 1))
    throw new Error("A bolsa parcial deve manter um valor de pelo menos um centavo.");
  return {
    chargedCents,
    receivableCents,
    feeCents: chargedCents - receivableCents,
    installmentCents,
  };
}

function validPriceOverride(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= MAX_CENTS;
}

function materialChargedCents(
  input: Parameters<typeof materialScholarshipQuote>[0],
  installmentCents: number,
): number {
  if (input.priceOverrideCents !== undefined)
    return priceAfterDiscountCents(input.priceOverrideCents, input.scholarshipPct);
  if (input.payment === "CASH")
    return priceAfterDiscountCents(input.quote.cashCents, input.scholarshipPct);
  return installmentCents * input.quote.installments;
}
