import { cardFeeQuote, isCardFee, type CardFeeBearer } from "@lazuli/domain";
import type { PaymentCardFee } from "@lazuli/validators";
import type { PaymentDraft, PreviewRow } from "./draft";

/** Where the percentage on screen came from; "missing" means nobody set one for these times. */
export type FeeSource = "agreed" | "configured" | "edited" | "missing";
/** Why a fee agreed at enrollment is not the one suggested. */
export type AgreedElsewhere =
  | { reason: "times"; pct: number; times: number }
  | { reason: "conflict" };
export type ReceiptFee = {
  source: FeeSource;
  elsewhere: AgreedElsewhere | null;
  /** As typed or suggested, with a comma. */
  text: string;
  bearer: CardFeeBearer;
  booksCents: number;
  feeCents: number;
  /** What the student pays and what is left to the school, tuition included. */
  chargedCents: number;
  schoolCents: number;
  /** What is sent to the server; none while the percentage is not a usable one. */
  command: PaymentCardFee | null;
};
type FeeTerms = NonNullable<PreviewRow["cardFee"]>;
type Receipt = {
  commandId: string;
  amountCents: number;
  allocations: { installmentId: string; amountCents: number }[];
};

const PCT = /^\d{1,2}(?:,\d{1,4})?$/u;
export const formatPct = (pct: number): string =>
  pct.toLocaleString("pt-BR", { maximumFractionDigits: 4 });
const parsePct = (text: string): number | null =>
  PCT.test(text) ? Number(text.replace(",", ".")) : null;

type FeeInput = { draft: PaymentDraft; preview: PreviewRow[]; times: number };

/** Only books paid in credit have a card fee; everything else in the receipt stays out of it. */
export function receiptFee(receipt: Receipt, input: FeeInput): ReceiptFee | null {
  const books = input.draft.externalFinancing ? receiptBooks(receipt, input.preview) : [];
  if (books.length === 0) return null;
  const { source, elsewhere, text, bearer } = feeChoice(receipt, { ...input, books });
  const booksCents = books.reduce((sum, book) => sum + book.amountCents, 0);
  const command = feeCommand({
    text,
    priceCents: booksCents,
    bearer,
    slipCents: input.draft.slipCents?.[receipt.commandId],
  });
  const feeCents = command?.feeCents ?? 0;
  const byStudent = bearer === "STUDENT";
  return {
    source,
    elsewhere,
    text,
    bearer,
    booksCents,
    feeCents,
    chargedCents: receipt.amountCents + (byStudent ? feeCents : 0),
    schoolCents: receipt.amountCents - (byStudent ? 0 : feeCents),
    command,
  };
}

/**
 * What a card slip settles: its total is what the student paid, with the fee inside when the student
 * bears it. Nothing is guessed while the fee is unknown.
 */
export function settledBySlip(
  slip: { commandId: string; installmentId: string; cents: number },
  input: FeeInput,
): number | null {
  const { commandId, installmentId, cents } = slip;
  const fee = receiptFee(
    { commandId, amountCents: cents, allocations: [{ installmentId, amountCents: cents }] },
    input,
  );
  if (!fee) return cents;
  if (!fee.command) return null;
  if (fee.bearer === "SCHOOL") return cents;
  return (
    cardFeeQuote({ priceCents: cents, cardFeePct: fee.command.pct, bearer: "SCHOOL" })
      .schoolCents || null
  );
}

type Book = { terms: FeeTerms; amountCents: number };
function receiptBooks(receipt: Receipt, preview: PreviewRow[]): Book[] {
  return receipt.allocations.flatMap((row) => {
    const terms = preview.find((entry) => entry.installmentId === row.installmentId)?.cardFee;
    return terms ? [{ terms, amountCents: row.amountCents }] : [];
  });
}

/** What was changed by hand over what is suggested. */
function feeChoice(
  receipt: Receipt,
  { draft, times, books }: FeeInput & { books: Book[] },
): Pick<ReceiptFee, "source" | "elsewhere" | "text" | "bearer"> {
  const { pct, bearer = "STUDENT" } = draft.cardFees[receipt.commandId] ?? {};
  const suggested = suggestedFee(
    books.map((book) => book.terms),
    times,
  );
  return { ...suggested, bearer, ...(pct === undefined ? {} : { source: "edited", text: pct }) };
}

function feeCommand({
  text,
  priceCents,
  bearer,
  slipCents,
}: {
  text: string;
  priceCents: number;
  bearer: CardFeeBearer;
  slipCents: number | undefined;
}): PaymentCardFee | null {
  const pct = parsePct(text);
  if (pct === null) return null;
  try {
    const quote = { priceCents, cardFeePct: pct, bearer };
    // The total on the slip is what was paid, so the fee takes the cent rounding may leave out.
    const onSlip = (slipCents ?? 0) - priceCents;
    const feeCents = isCardFee({ ...quote, feeCents: onSlip })
      ? onSlip
      : cardFeeQuote(quote).feeCents;
    return { pct, bearer, feeCents };
  } catch {
    // Beyond what the card total can hold.
    return null;
  }
}

/** The agreed fee wins when it was agreed for these times and by every book in the receipt. */
export function suggestedFee(
  books: FeeTerms[],
  times: number,
): Pick<ReceiptFee, "source" | "elsewhere" | "text"> {
  const agreed = books.flatMap((book) => (book.agreed ? [book.agreed] : []));
  const [first] = agreed;
  const same =
    first &&
    agreed.length === books.length &&
    agreed.every((entry) => entry.pct === first.pct && entry.times === first.times);
  if (same && first.times === times)
    return { source: "agreed", elsewhere: null, text: formatPct(first.pct) };
  const elsewhere = agreedElsewhere(first, Boolean(same));
  const pct = books[0]?.configured[String(times)];
  return pct === undefined
    ? { source: "missing", elsewhere, text: "" }
    : { source: "configured", elsewhere, text: formatPct(pct) };
}

function agreedElsewhere(
  first: FeeTerms["agreed"] | undefined,
  same: boolean,
): AgreedElsewhere | null {
  if (!first) return null;
  return same ? { reason: "times", ...first } : { reason: "conflict" };
}
