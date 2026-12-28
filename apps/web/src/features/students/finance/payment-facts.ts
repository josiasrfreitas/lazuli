import { cardFeeQuote, type CardFeeBearer } from "@lazuli/domain";
import type { Charge } from "@lazuli/domain/student-ledger";
import type { StudentLedger } from "@lazuli/validators";
import type { ReceiptFields } from "../../installments/payment/receipt-fields";
import { suggestedFee, type ReceiptFee } from "../../installments/payment/card-fee";
import { readDate } from "./read-date";
import type { LedgerExtras } from "./use-ledger-saving";

/** What was typed about how the money came, besides the amount, the day and the method. */
export type FactsTyped = {
  /** Null until the person says it: then it is what the enrollment agreed, or at once. */
  times: number | null;
  pct: string | null;
  bearer: CardFeeBearer;
  /** Who made the Pix; null while nobody said that it was someone else. */
  thirdParty: string | null;
  proof: ProofTyped | null;
};
export type ProofRead = { cents: number | null; on: string | null; payer: string | null };
/** `read` is undefined while the file is still being read. */
export type ProofTyped = { file: File | null; error: string | null; read?: ProofRead };
export const NO_FACTS: FactsTyped = {
  times: null,
  pct: null,
  bearer: "STUDENT",
  thirdParty: null,
  proof: null,
};

export function proofRead({ date, cents, payer }: ReceiptFields, today: string): ProofRead {
  return {
    cents: cents ?? null,
    on: date ? readDate(date, { near: today }) : null,
    payer: payer ?? null,
  };
}

const PCT = /^\d{1,2}(?:,\d{1,4})?$/u;
export type CardTerms = {
  times: number;
  /** Only books have a fee. */
  fee: ReceiptFee | null;
};
function feeCentsOf(
  { pct, booksCents }: { pct: number | null; booksCents: number },
  bearer: CardFeeBearer,
): number {
  if (pct === null || booksCents === 0) return 0;
  return cardFeeQuote({ priceCents: booksCents, cardFeePct: pct, bearer }).feeCents;
}
const pctIn = (text: string): number | null =>
  PCT.test(text) ? Number(text.replace(",", ".")) : null;
/** Everything the card adds to this money: in how many times, the fee and who bears it. */
export function cardTerms(
  { times, pct, bearer }: Pick<FactsTyped, "times" | "pct" | "bearer">,
  input: {
    planned: StudentLedger["details"]["planned"][string] | undefined;
    cardFees: StudentLedger["cardFees"];
    parts: readonly { charge: Charge; cents: number }[];
  },
): CardTerms {
  const { planned, cardFees, parts } = input;
  const count = times ?? planned?.installments ?? 1;
  const books = parts.filter(({ charge }) => charge.kind === "MATERIAL");
  if (books.length === 0) return { times: count, fee: null };
  const agreed = planned ? { pct: planned.feePct, times: planned.installments } : null;
  const suggested = suggestedFee([{ agreed, configured: cardFees }], count);
  const { source, text } = pct === null ? suggested : { source: "edited" as const, text: pct };
  const sum = (rows: typeof parts): number => rows.reduce((total, row) => total + row.cents, 0);
  const booksCents = sum(books);
  const amount = sum(parts);
  const known = pctIn(text);
  const feeCents = feeCentsOf({ pct: known, booksCents }, bearer);
  const byStudent = bearer === "STUDENT";
  return {
    times: count,
    fee: {
      source,
      elsewhere: suggested.elsewhere,
      text,
      bearer,
      booksCents,
      feeCents,
      chargedCents: amount + (byStudent ? feeCents : 0),
      schoolCents: amount - (byStudent ? 0 : feeCents),
      command: known === null ? null : { pct: known, bearer, feeCents },
    },
  };
}

type Payment = NonNullable<LedgerExtras["payments"]>[number];
const cardSent = ({ times, fee }: CardTerms): NonNullable<Payment["card"]> => ({
  installments: times,
  feePct: fee?.command?.pct ?? 0,
  bearer: fee?.bearer ?? "SCHOOL",
});
/** What the server has to know about the payment; null when there is nothing to say. */
export function paymentFacts(
  { thirdParty }: Pick<FactsTyped, "thirdParty">,
  card: CardTerms | null,
): Pick<Payment, "thirdPartyName" | "card"> | null {
  const name = thirdParty?.trim();
  if (!name && !card) return null;
  return {
    ...(name && { thirdPartyName: name }),
    ...(card && { card: cardSent(card) }),
  };
}

const plain = (name: string): string[] =>
  name
    .normalize("NFD")
    .replaceAll(/[\u0300-\u036F.]/gu, "")
    .toLowerCase()
    .split(/\s+/u)
    .filter(Boolean);
/** Banks shorten the names in the middle, so the first and the last ones are compared. */
export function samePerson(one: string, other: string): boolean {
  const [left, right] = [plain(one), plain(other)];
  return left[0] === right[0] && left.at(-1) === right.at(-1);
}
