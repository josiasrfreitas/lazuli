import {
  quoteSettlement,
  type SettlementPayment,
  type SettlementQuote,
} from "./payment-settlement.js";
import {
  completedDiscount,
  settlementCorrections,
  settlementKnownOn,
  type SettlementHistory,
} from "./settlement-corrections.js";

/** What staff decide about a payment beyond its amount and its day. */
export type ReceiptChoice = {
  lateFeeCents?: number | undefined;
  /** Replaces the interest of the contract, zero too; absent keeps it. */
  interestCents?: number | undefined;
  grantsPunctuality?: boolean | undefined;
  forgivesCharges?: boolean | undefined;
};
/** What is already on the books after the payment date: a negotiation, a receipt, a refund. */
export type LaterFacts = {
  /** Date of the last of them. */
  through: string;
  /** What stays owed on the books after this payment and them; differs from the quote's own. */
  balanceCents: number;
  /** Punctuality discount that this payment completes together with other receipts. */
  discount: ReturnType<typeof completedDiscount>;
};
export type PricedReceipt = {
  quote: SettlementQuote;
  /** Late fee, typed interest and waivers of this payment. */
  facts: SettlementPayment[];
  forgivenChargesCents: number;
  later: LaterFacts | undefined;
};
/** Why a payment cannot be recorded with that amount on that day. */
export type ReceiptRefusal =
  | {
      /** Later facts leave part of the money without anything to pay. */
      kind: "LEFT_OVER";
      receivedCents: number;
      leftOverCents: number;
      fitsCents: number;
      through: string;
    }
  | { kind: "SETTLED"; receivedCents: number }
  | { kind: "NOTHING_OWED" };
export type FittedReceipt =
  | { priced: PricedReceipt; refusal: null }
  | { priced: null; refusal: ReceiptRefusal };
export type ReceiptRequest = {
  history: SettlementHistory;
  date: string;
  /** Absent asks for the amount to suggest. */
  amountCents?: number | undefined;
  choice?: ReceiptChoice | undefined;
  /** When it is recorded, which orders it among the facts of its day. */
  recordedAt: string;
};

const totalOf = (rows: readonly SettlementPayment[]): number =>
  rows.reduce((sum, { amountCents }) => sum + amountCents, 0);

/** The date of the last thing that counts; a cancelled receipt no longer does. */
export function lastFactDate(history: SettlementHistory): string {
  const dates = [
    ...history.payments.filter((row) => row.amountCents > 0),
    ...history.refunds,
    ...history.principalAdjustments,
    ...history.chargeAdjustments,
    ...history.postedInterest,
    ...history.suspensions,
  ].map((fact) => fact.date);
  return dates.toSorted().at(-1) ?? history.terms.dueDate;
}

const recorded = (rows: SettlementPayment[]): SettlementPayment[] =>
  rows.filter(({ mark }) => mark !== "correction");

/** The entries as they were recorded, before any was fitted to a payment entered out of order. */
export function withoutCorrections(history: SettlementHistory): SettlementHistory {
  return {
    ...history,
    chargeAdjustments: recorded(history.chargeAdjustments),
    postedInterest: recorded(history.postedInterest),
  };
}

/**
 * What is recorded now comes after everything on the books, whichever clock wrote that. Among facts
 * of the same day the order says which ones the money could already pay.
 */
function recordedLast(request: ReceiptRequest): ReceiptRequest {
  const { history, recordedAt } = request;
  const rows = [
    ...history.payments,
    ...history.refunds,
    ...history.principalAdjustments,
    ...history.chargeAdjustments,
    ...history.postedInterest,
    ...history.suspensions,
  ];
  let last = 0;
  for (const row of rows) last = Math.max(last, Date.parse(row.recordedAt ?? recordedAt));
  return last < Date.parse(recordedAt)
    ? request
    : { ...request, recordedAt: new Date(last + 1).toISOString() };
}

function choiceFacts(
  { date, choice, recordedAt }: ReceiptRequest,
  contractInterestCents: number,
): SettlementPayment[] {
  const { lateFeeCents = 0, interestCents } = choice ?? {};
  const fact = (
    amountCents: number,
    rest: Pick<SettlementPayment, "waives" | "mark"> = {},
  ): SettlementPayment[] => (amountCents === 0 ? [] : [{ date, amountCents, recordedAt, ...rest }]);
  const replaced = interestCents === undefined ? 0 : contractInterestCents;
  return [
    ...fact(lateFeeCents, { mark: "lateFee" }),
    ...fact(interestCents ?? 0),
    ...fact(-replaced, { waives: "newInterest" }),
  ];
}

function priceOf(request: ReceiptRequest, receivedCents: number | undefined): PricedReceipt {
  const { history, date, choice, recordedAt } = request;
  const known = settlementKnownOn(history, date);
  const contractual = quoteSettlement(known).newInterestCents;
  let facts = choiceFacts(request, contractual);
  const quoted = (): SettlementQuote =>
    quoteSettlement({
      ...known,
      receivedCents,
      grantDiscountAnyDate: choice?.grantsPunctuality === true,
      chargeAdjustments: [...(known.chargeAdjustments ?? []), ...facts],
    });
  let quote = quoted();
  // Forgiving cancels every late fee and interest still open that day, with one more entry.
  const forgivenChargesCents = choice?.forgivesCharges ? quote.outstandingChargesCents : 0;
  if (forgivenChargesCents > 0) {
    facts = [
      ...facts,
      { date, amountCents: -forgivenChargesCents, recordedAt, waives: "everything" },
    ];
    quote = quoted();
  }
  const priced = { quote, facts, forgivenChargesCents };
  return { ...priced, later: laterFacts(request, priced) };
}

const refundedAfter = ({ history, date }: ReceiptRequest): number =>
  totalOf(history.refunds.filter((row) => row.date > date));

/** What a payment dated before facts already on the books leaves owed after them. */
function laterFacts(
  request: ReceiptRequest,
  priced: Omit<PricedReceipt, "later">,
): LaterFacts | undefined {
  const { quote } = priced;
  const recorded = withoutCorrections(request.history);
  const through = lastFactDate(recorded);
  if (through <= request.date) return undefined;
  // Typing more than what is owed is refused on its own; it is not money left over by a date.
  const paidCents =
    refundedAfter(request) === 0
      ? Math.min(quote.receivedCents, quote.settlementCents)
      : quote.receivedCents;
  const books = withPayment({ ...request, history: recorded }, { ...priced, paidCents });
  const known = recorded.principalAdjustments.some(({ mark }) => mark === "punctuality");
  const discount = quote.discountCents > 0 || known ? null : completedDiscount(books);
  const { balanceCents } = settlementCorrections(withDiscount(books, { discount }), through);
  return { through, balanceCents, discount };
}

function withDiscount(
  history: SettlementHistory,
  {
    discount,
    source = {},
  }: {
    discount: LaterFacts["discount"];
    source?: Pick<SettlementPayment, "sourceId" | "recordedAt">;
  },
): SettlementHistory {
  if (!discount) return history;
  const { date, amountCents } = discount;
  return {
    ...history,
    principalAdjustments: [
      ...history.principalAdjustments,
      { ...source, date, amountCents: -amountCents, mark: "punctuality" },
    ],
  };
}

/** What was waived with nothing to waive yet: it still holds when an earlier fact brings interest. */
function openWaivers(
  { date, choice, recordedAt }: ReceiptRequest,
  facts: readonly SettlementPayment[],
): SettlementPayment[] {
  const chosen = [
    ...(choice?.interestCents === undefined ? [] : (["newInterest"] as const)),
    ...(choice?.forgivesCharges ? (["everything"] as const) : []),
  ];
  return chosen
    .filter((waives) => facts.every((row) => row.waives !== waives))
    .map((waives) => ({ date, amountCents: 0, recordedAt, waives }));
}

/** The books once this receipt and its own entries are recorded. */
function withPayment(
  request: ReceiptRequest,
  input: Omit<PricedReceipt, "later"> & { paidCents: number; sourceId?: string },
): SettlementHistory {
  const { history, date, choice, recordedAt } = request;
  const { quote, facts, paidCents, sourceId } = input;
  const source = sourceId === undefined ? {} : { sourceId };
  const fact = (amountCents: number): SettlementPayment => ({
    date,
    amountCents,
    recordedAt,
    ...source,
  });
  return {
    ...history,
    payments: [...history.payments, fact(paidCents)],
    principalAdjustments: [
      ...history.principalAdjustments,
      ...(quote.discountCents === 0
        ? []
        : [{ ...fact(-quote.discountCents), mark: "punctuality" as const }]),
    ],
    chargeAdjustments: [
      ...history.chargeAdjustments,
      ...[...facts, ...openWaivers(request, facts)].map((row) => ({ ...row, ...source })),
    ],
    postedInterest: [
      ...history.postedInterest,
      ...(quote.newInterestCents === 0 ? [] : [fact(quote.newInterestCents)]),
    ],
    grantDates: choice?.grantsPunctuality ? [...history.grantDates, date] : history.grantDates,
  };
}

/** One cent more may move interest by another cent; beyond that, the discount was completed. */
const ROUNDING_CENTS = 2;
const leftCents = (priced: PricedReceipt): number => priced.later?.balanceCents ?? 0;

/** What is left only falls as more is received, so the limit is found by halving. */
function mostThatFits(request: ReceiptRequest, limitCents: number): number {
  let most = 0;
  let beyond = limitCents + 1;
  while (beyond - most > 1) {
    const middle = Math.floor((most + beyond) / 2);
    if (leftCents(priceOf(request, middle)) >= 0) most = middle;
    else beyond = middle;
  }
  return most;
}

function leftOver(asked: PricedReceipt, fitsCents: number): FittedReceipt {
  return {
    priced: null,
    refusal: {
      kind: "LEFT_OVER",
      receivedCents: asked.quote.receivedCents,
      leftOverCents: -leftCents(asked),
      fitsCents,
      through: asked.later?.through ?? "",
    },
  };
}

/** Money beyond what was owed on its date is held only when a later refund gave it back. */
function withLaterRefund(priced: PricedReceipt, returnedCents: number): FittedReceipt {
  const { quote } = priced;
  if (returnedCents === 0 || quote.receivedCents <= quote.settlementCents)
    return { priced, refusal: null };
  const held = { ...quote, settlementCents: quote.receivedCents, remainingCents: 0 };
  return { priced: { ...priced, quote: held }, refusal: null };
}

/**
 * The price of a payment on any day, weighed against whatever was recorded after it. Money may
 * never be left over: without an amount the most that fits is suggested, and one beyond it is
 * refused with what is needed to say where the rest goes.
 */
export function fitReceipt(asking: ReceiptRequest): FittedReceipt {
  const request = recordedLast(asking);
  const asked = priceOf(request, request.amountCents);
  const returnedCents = refundedAfter(request);
  const { receivedCents, settlementCents } = asked.quote;
  if (request.amountCents === undefined) return suggested(request, asked);
  if (leftCents(asked) < 0) return leftOver(asked, mostThatFits(request, receivedCents));
  if (settlementCents === 0 && returnedCents === 0 && receivedCents > 0)
    return { priced: null, refusal: { kind: "SETTLED", receivedCents } };
  return withLaterRefund(asked, returnedCents);
}

function suggested(request: ReceiptRequest, asked: PricedReceipt): FittedReceipt {
  const { settlementCents } = asked.quote;
  const returnedCents = refundedAfter(request);
  // What the date alone owed does not pay what a later refund reopened: suggest that as well.
  const reopened = returnedCents > 0 && (settlementCents === 0 || leftCents(asked) > 0);
  if (leftCents(asked) >= 0 && !reopened) return { priced: asked, refusal: null };
  const most = mostThatFits(request, settlementCents + returnedCents);
  if (most === 0) return { priced: null, refusal: { kind: "NOTHING_OWED" } };
  const fitting = priceOf(request, most);
  const completing = priceOf(request, most + 1);
  // The payment that completes the discount leaves a later receipt over: say so, not a cent less.
  if (leftCents(completing) < 0 && leftCents(fitting) - leftCents(completing) > ROUNDING_CENTS)
    return leftOver(completing, most);
  return withLaterRefund(fitting, returnedCents);
}

/** What the entries after a payment's real day need to fit it; earlier corrections are replaced. */
export function historyCorrections(
  history: SettlementHistory,
  { keepsPaidInterest = false }: { keepsPaidInterest?: boolean } = {},
): Pick<ReturnType<typeof settlementCorrections>, "interest" | "waivers"> & {
  /** Money left without anything to pay. */
  creditCents: number;
} {
  const recorded = withoutCorrections(history);
  const found = settlementCorrections(recorded, lastFactDate(recorded));
  const { waivers } = found;
  let creditCents = Math.max(0, -found.balanceCents);
  if (!keepsPaidInterest) return { interest: found.interest, waivers, creditCents };
  // Interest already paid is not given back as credit: the latest corrections give way first.
  const interest = found.interest
    .toReversed()
    .flatMap((row) => {
      if (row.amountCents >= 0) return [row];
      const kept = Math.min(creditCents, -row.amountCents);
      creditCents -= kept;
      const amountCents = row.amountCents + kept;
      return amountCents === 0 ? [] : [{ ...row, amountCents }];
    })
    .toReversed();
  return { interest, waivers, creditCents };
}

/**
 * The history after a receipt that fits, with the entries the server writes for it and for what
 * came later. `priced` is the answer of `fitReceipt` for the same request.
 */
export function recordReceipt(
  asked: ReceiptRequest,
  input: {
    priced: PricedReceipt;
    sourceId: string;
    /** Part of the charge that staff gave up when this money came in. */
    forgivenCents?: number;
  },
): SettlementHistory {
  const request = recordedLast(asked);
  const { priced, sourceId, forgivenCents = 0 } = input;
  const { date, recordedAt } = request;
  const paid = withPayment(request, {
    ...priced,
    sourceId,
    paidCents: priced.quote.receivedCents,
  });
  const source = { sourceId, recordedAt };
  const books = withDiscount(paid, { discount: priced.later?.discount ?? null, source });
  const settled: SettlementHistory =
    forgivenCents === 0
      ? books
      : {
          ...books,
          principalAdjustments: [
            ...books.principalAdjustments,
            { ...source, date, amountCents: -forgivenCents, mark: "forgiven" },
          ],
        };
  return priced.later ? withCorrections(settled, recordedAt) : settled;
}

/** The history with the entries that fit what came later to what was just recorded. */
function withCorrections(history: SettlementHistory, recordedAt: string): SettlementHistory {
  const { interest, waivers } = historyCorrections(history);
  const recorded = withoutCorrections(history);
  return {
    ...recorded,
    chargeAdjustments: [
      ...recorded.chargeAdjustments,
      ...waivers.map((row) => ({ recordedAt, ...row, mark: "correction" as const })),
    ],
    postedInterest: [
      ...recorded.postedInterest,
      ...interest.map((row) => ({ ...row, recordedAt, mark: "correction" as const })),
    ],
  };
}

/**
 * The history after money of a receipt went back. The receipt did happen, with its late fee, its
 * interest and its discount; what the money had paid is owed again.
 */
export function recordRefund(
  history: SettlementHistory,
  refund: { sourceId: string; date: string; amountCents: number; recordedAt: string },
): SettlementHistory {
  return withCorrections({ ...history, refunds: [...history.refunds, refund] }, refund.recordedAt);
}

export type SettledParts = {
  punctual: number;
  lateFee: number;
  interest: number;
  forgiven: number;
  /** Above everything that was due. */
  excess: number;
  /** Late fee and interest no payment reached yet. */
  pending: number;
};

/** Money cannot have paid what was only charged after it. */
function isAfter(charge: SettlementPayment, payment: SettlementPayment): boolean {
  if (charge.date !== payment.date) return charge.date > payment.date;
  if (charge.mark === "correction" || !charge.recordedAt || !payment.recordedAt) return false;
  return charge.recordedAt > payment.recordedAt;
}

/** What the money that came in was for, told by the entries it left, so it adds up to the books. */
export function settledFrom(
  history: SettlementHistory,
  receipts: readonly { id: string; cents: number }[],
): SettledParts {
  const charges = [...history.chargeAdjustments, ...history.postedInterest];
  const from = (rows: readonly SettlementPayment[], id: string): number =>
    totalOf(rows.filter(({ sourceId }) => sourceId === id));
  const marked = (mark: SettlementPayment["mark"]): number =>
    Math.max(0, -totalOf(history.principalAdjustments.filter((row) => row.mark === mark)));
  const balance =
    history.nominalCents +
    totalOf(history.principalAdjustments) +
    totalOf(charges) -
    totalOf(history.payments) +
    totalOf(history.refunds);
  let unsourced = charges.filter((row) => receipts.every(({ id }) => id !== row.sourceId));
  let pending = 0;
  let elsewhere = 0;
  // Each payment settles the late fee and the interest before the charge itself.
  for (const { id, cents } of receipts) {
    const own = from(history.payments, id) - from(history.refunds, id);
    // A corrected receipt is there twice: worth nothing on its old day, and standing on the new one.
    const payment = history.payments.findLast(
      ({ sourceId, amountCents }) => sourceId === id && amountCents > 0,
    );
    const later = unsourced.filter((row) => payment && isAfter(row, payment));
    pending += totalOf(unsourced) - totalOf(later);
    unsourced = later;
    pending = Math.max(0, pending + from(charges, id) - own);
    elsewhere += cents - own;
  }
  pending = Math.min(Math.max(0, balance), pending + totalOf(unsourced));
  const paid = Math.max(0, totalOf(charges) - pending);
  const lateFees = totalOf(charges.filter(({ mark }) => mark === "lateFee"));
  const lateFee = Math.max(0, Math.min(paid, lateFees));
  return {
    punctual: marked("punctuality"),
    lateFee,
    interest: paid - lateFee,
    forgiven: marked("forgiven"),
    excess: Math.max(0, -balance) + elsewhere,
    pending,
  };
}
