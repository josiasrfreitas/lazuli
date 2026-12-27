import {
  completedDiscount,
  settlementCorrections,
  type SettlementHistory,
  type SettlementPayment,
  type SettlementQuote,
} from "@lazuli/domain";
import { PaymentGuidanceError, type GuidanceReceipt } from "./payment-guidance.js";
import type { SettlementItem } from "./settlement-data.js";
import {
  isBackdatedCorrection,
  isPunctualityDiscount,
  lastFactDate,
  netCents,
  settlementHistory,
} from "./settlement-history.js";
import { dateBR, moneyBRL, toDateOnlyString } from "./shared.js";

/** What is already on the books after the payment date: a negotiation, a receipt, a refund. */
export type LaterFacts = {
  /** Date of the last of them. */
  through: string;
  /** What stays owed on the books after this payment and them; differs from the quote's own. */
  balanceCents: number;
  /** Punctuality discount that this payment completes together with other receipts. */
  discount: ReturnType<typeof completedDiscount>;
};
export type ChargeFact = SettlementPayment & { recordedAt: string };
export type PricedPayment = {
  quote: SettlementQuote;
  facts: ChargeFact[];
  forgivenChargesCents: number;
  later: LaterFacts | undefined;
};
type Requested = { item: SettlementItem; date: string; amountCents?: number | undefined };

/** One cent more may move interest by another cent; beyond that, the discount was completed. */
const ROUNDING_CENTS = 2;

type Price = (receivedCents: number | undefined) => PricedPayment;
const leftCents = (priced: PricedPayment): number => priced.later?.balanceCents ?? 0;

/**
 * Money may never be left over once later facts are weighed. Without a typed amount the most that
 * fits is suggested; a typed one beyond it is refused with a way to record what really happened.
 */
export function fittingPayment(price: Price, input: Requested): PricedPayment {
  const asked = price(input.amountCents);
  const returnedCents = laterRefundCents(input);
  if (input.amountCents === undefined)
    return suggestedPayment(price, { input, asked, returnedCents });
  if (leftCents(asked) < 0)
    throw excess(input, { asked, most: mostThatFits(price, asked.quote.receivedCents) });
  const settled = asked.quote.settlementCents === 0 && returnedCents === 0;
  if (settled && asked.quote.receivedCents > 0) throw alreadySettled(input, asked);
  return withLaterRefund(asked, returnedCents);
}

function suggestedPayment(
  price: Price,
  context: { input: Requested; asked: PricedPayment; returnedCents: number },
): PricedPayment {
  const { input, asked, returnedCents } = context;
  const { settlementCents } = asked.quote;
  // Nothing owed on the date yet, but a later refund reopened it: suggest what that one left.
  const reopened = settlementCents === 0 && returnedCents > 0;
  if (leftCents(asked) >= 0 && !reopened) return asked;
  const most = mostThatFits(price, settlementCents + returnedCents);
  if (most === 0) throw nothingOwed(input);
  const suggested = price(most);
  const completing = price(most + 1);
  // The payment that completes the discount leaves a later receipt over: say so, not a cent less.
  if (leftCents(completing) < 0 && leftCents(suggested) - leftCents(completing) > ROUNDING_CENTS)
    throw excess(input, { asked: completing, most });
  return withLaterRefund(suggested, returnedCents);
}

/** What is left only falls as more is received, so the limit is found by halving. */
function mostThatFits(price: Price, limitCents: number): number {
  let most = 0;
  let beyond = limitCents + 1;
  while (beyond - most > 1) {
    const middle = Math.floor((most + beyond) / 2);
    if (leftCents(price(middle)) >= 0) most = middle;
    else beyond = middle;
  }
  return most;
}

/** Money beyond what was owed on its date is held only when a later refund gave it back. */
function withLaterRefund(priced: PricedPayment, returnedCents: number): PricedPayment {
  const { quote } = priced;
  if (returnedCents === 0 || quote.receivedCents <= quote.settlementCents) return priced;
  return {
    ...priced,
    quote: { ...quote, settlementCents: quote.receivedCents, remainingCents: 0 },
  };
}

function laterRefundCents({ item, date }: Requested): number {
  return settlementHistory(item)
    .refunds.filter((row) => row.date > date)
    .reduce((sum, row) => sum + row.amountCents, 0);
}

/** What a payment dated before facts already on the books leaves owed after them. */
export function laterFacts(input: {
  item: SettlementItem;
  date: string;
  now: Date;
  granted: boolean;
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
  const books = withPayment(recorded, { ...input, capped: laterRefundCents(input) === 0 });
  const discounted =
    input.quote.discountCents > 0 || item.adjustments.some((row) => isPunctualityDiscount(row));
  const discount = discounted ? null : completedDiscount(books);
  const { balanceCents } = settlementCorrections(
    discount
      ? {
          ...books,
          principalAdjustments: [
            ...books.principalAdjustments,
            { date: discount.date, amountCents: -discount.amountCents },
          ],
        }
      : books,
    through,
  );
  return { through, balanceCents, discount };
}

/** The books as they will be once this receipt and its own entries are recorded. */
function withPayment(
  history: SettlementHistory,
  input: {
    date: string;
    now: Date;
    granted: boolean;
    capped: boolean;
    quote: SettlementQuote;
    facts: ChargeFact[];
  },
): SettlementHistory {
  const { date, quote, facts } = input;
  const fact = (amountCents: number): ChargeFact => ({
    date,
    amountCents,
    recordedAt: input.now.toISOString(),
  });
  // Typing more than what is owed is refused on its own; it is not money left over by a date.
  const receivedCents = input.capped
    ? Math.min(quote.receivedCents, quote.settlementCents)
    : quote.receivedCents;
  return {
    ...history,
    payments: [...history.payments, fact(receivedCents)],
    principalAdjustments: [...history.principalAdjustments, fact(-quote.discountCents)],
    chargeAdjustments: [...history.chargeAdjustments, ...facts],
    postedInterest: [...history.postedInterest, fact(quote.newInterestCents)],
    grantDates: input.granted ? [...history.grantDates, date] : history.grantDates,
  };
}

/** Receipts still standing on the dates that matter, the newest first: the order they are cancelled in. */
function standingReceipts(
  item: SettlementItem,
  isIncluded: (date: string) => boolean,
): GuidanceReceipt[] {
  return item.allocations
    .toSorted(
      (left, right) =>
        +right.paymentEntry.date - +left.paymentEntry.date ||
        +right.paymentEntry.createdAt - +left.paymentEntry.createdAt,
    )
    .map((row): GuidanceReceipt => ({
      paymentEntryId: row.paymentEntryId,
      paymentAllocationId: row.id,
      amountCents: netCents(row),
      date: toDateOnlyString(row.paymentEntry.date),
    }))
    .filter((row) => row.amountCents > 0 && isIncluded(row.date));
}

const receiptText = (row: GuidanceReceipt): string =>
  `${moneyBRL(row.amountCents)} em ${dateBR(row.date)}`;
const labelOf = ({ item }: Requested): string => `Parcela ${item.sequenceNumber}`;

/**
 * Every way out keeps the real amounts and dates: the part that is left over goes to another
 * installment or back to the family, never to a date or an amount that did not happen.
 */
function excess(
  input: Requested,
  { asked, most }: { asked: PricedPayment; most: number },
): PaymentGuidanceError {
  const { item, date } = input;
  const amountCents = asked.quote.receivedCents;
  const refused = cancelReceipts(input, {
    amountCents,
    leftOverCents: -leftCents(asked),
    fitsCents: most,
    receipts: standingReceipts(item, (day) => day > date),
  });
  if (refused) return refused;
  const label = labelOf(input);
  const reason = `porque o valor da parcela diminuiu até ${dateBR(asked.later?.through ?? date)}`;
  return new PaymentGuidanceError(
    most > 0
      ? `${label}: cabem no máximo ${moneyBRL(most)} com a data ${dateBR(date)}, ${reason}. Registre esse valor aqui e os outros ${moneyBRL(amountCents - most)} em outra parcela, com a mesma data.`
      : `${label}: não há saldo para um pagamento em ${dateBR(date)}, ${reason}. Registre-o em outra parcela, com a mesma data.`,
    {
      code: "RECORD_ELSEWHERE",
      amountCents: amountCents - most,
      fitsCents: most,
      receipts: [],
    },
  );
}

/**
 * Nothing was owed on the date any more. On the day of the receipt that settled it, either order is
 * possible, so it is the same case as an earlier payment. After that day, cancelling part of the
 * receipt would charge interest, or lose the discount, to a family that had already settled it.
 */
function alreadySettled(input: Requested, asked: PricedPayment): PaymentGuidanceError {
  const { item, date } = input;
  const amountCents = asked.quote.receivedCents;
  const refused = cancelReceipts(input, {
    amountCents,
    leftOverCents: amountCents,
    fitsCents: 0,
    receipts: standingReceipts(item, (day) => day >= date),
  });
  if (refused) return refused;
  const [last] = standingReceipts(item, () => true);
  const settled = last
    ? `já foi quitada, com o recebimento de ${receiptText(last)}`
    : `não há saldo para um pagamento em ${dateBR(date)}`;
  return new PaymentGuidanceError(
    `${labelOf(input)}: ${settled}. Se este é outro pagamento, registre os ${moneyBRL(amountCents)} em outra parcela, com a data ${dateBR(date)}.`,
    { code: "RECORD_ELSEWHERE", amountCents, fitsCents: 0, receipts: last ? [last] : [] },
  );
}

/** Null when the receipts do not hold as much as what is left over. */
function cancelReceipts(
  input: Requested,
  found: {
    amountCents: number;
    leftOverCents: number;
    fitsCents: number;
    receipts: GuidanceReceipt[];
  },
): PaymentGuidanceError | null {
  const { leftOverCents, fitsCents, receipts } = found;
  const parts = partsToMove(receipts, leftOverCents);
  if (!parts) return null;
  const date = dateBR(input.date);
  const recorded = parts.map((part) => receiptText(part.receipt)).join(" e de ");
  const when = parts.every((part) => part.receipt.date > input.date) ? " posterior" : "";
  const over = `${labelOf(input)}: com ${moneyBRL(found.amountCents)} em ${date}, sobram ${moneyBRL(leftOverCents)}, porque já há recebimento${when} de ${recorded}.`;
  const refund = "Se o dinheiro voltou para a família, registre uma devolução em vez do estorno.";
  const guidance = {
    code: "CANCEL_RECEIPTS" as const,
    amountCents: leftOverCents,
    fitsCents,
    receipts: parts.map((part) => ({ ...part.receipt, amountCents: part.cents })),
  };
  const [part] = parts;
  if (parts.length === 1 && part)
    return new PaymentGuidanceError(
      `${over} Estorne ${moneyBRL(part.cents)} desse recebimento, registre este pagamento e lance os ${moneyBRL(part.cents)} em outra parcela, com a data ${dateBR(part.receipt.date)}. ${refund}`,
      guidance,
    );
  const steps = parts.map(
    (row) => `${moneyBRL(row.cents)} do recebimento de ${dateBR(row.receipt.date)}`,
  );
  return new PaymentGuidanceError(
    `${over} Estorne ${steps.join(" e ")}, registre este pagamento e lance esses valores em outra parcela, cada um com a sua data. ${refund}`,
    guidance,
  );
}

/** Which part of each receipt to move so that nothing is left over; null when they do not suffice. */
function partsToMove(
  receipts: GuidanceReceipt[],
  leftOverCents: number,
): { receipt: GuidanceReceipt; cents: number }[] | null {
  const parts: { receipt: GuidanceReceipt; cents: number }[] = [];
  let missing = leftOverCents;
  for (const receipt of receipts) {
    if (missing <= 0) break;
    const cents = Math.min(receipt.amountCents, missing);
    parts.push({ receipt, cents });
    missing -= cents;
  }
  return missing > 0 || parts.length === 0 ? null : parts;
}

function nothingOwed(input: Requested): PaymentGuidanceError {
  const { item, date } = input;
  const [last] = standingReceipts(item, (day) => day > date);
  const guidance = { amountCents: null, fitsCents: 0 };
  return last
    ? new PaymentGuidanceError(
        `${labelOf(input)}: já foi quitada, com o recebimento posterior de ${receiptText(last)}. Se houve outro pagamento em ${dateBR(date)}, informe o valor recebido para ver como registrar.`,
        { ...guidance, code: "INFORM_AMOUNT", receipts: [last] },
      )
    : new PaymentGuidanceError(
        `${labelOf(input)}: não há saldo para um pagamento em ${dateBR(date)}, porque o valor da parcela diminuiu depois dessa data. Registre-o em outra parcela, com a mesma data.`,
        { ...guidance, code: "RECORD_ELSEWHERE", receipts: [] },
      );
}
