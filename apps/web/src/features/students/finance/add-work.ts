import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import {
  accountOf,
  balanceOf,
  expectedOn,
  stretched,
  suggestEnrollment,
  withPaidAddition,
  type Charge,
  type LedgerEnrollment,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import {
  additionOf,
  feeOf,
  isCounted,
  mostTimes,
  payerOf,
  pctOf,
  timesOf,
  type AddForm,
  type Addition,
} from "./add-form";
import type { BookChoice, useBooks } from "./books";
import { payerLacks, type Payer } from "./payer";
import { hasFullScholarship } from "./scholarship";
import { unfitCharge, type UnfitCharge } from "./terms-fit";
import { nameOf, unfitWords } from "./texts";
import { isWhole } from "./whole-number";
import type { Ledger } from "./use-ledger-saving";

/** Above any installment, for the charge that takes what was paid beyond the amount. */
const APART = 99;

/** The ledger with the new charges, the period they stretch and the money that already came. */
function withAddition(
  ledger: LedgerFacts,
  {
    rows,
    paid,
    enrollmentId,
    apart,
  }: Pick<Addition, "rows" | "paid"> & { enrollmentId: string | null; apart: string },
): LedgerFacts {
  const next = stretched<LedgerFacts>(
    { ...ledger, charges: [...ledger.charges, ...rows] },
    enrollmentId,
  );
  return paid
    ? withPaidAddition(next, {
        ...paid,
        apart: { id: apart, description: formatMessage(copyPt.ledgerFeesOf, date(paid.on)) },
      })
    : next;
}

export type Books = ReturnType<typeof useBooks>;
/** A book chosen by a link has no name until the catalog arrives. */
export const bookIn = ({ stageId, name }: BookChoice, books: Books): BookChoice =>
  stageId ? { stageId, name: books.nameOf(stageId) ?? name } : { stageId, name };

/** What was already agreed for that kind of charge; the price of a book is in the catalog. */
const knownAmount = (kind: AddForm["kind"], enrollment: LedgerEnrollment | null): number | null =>
  (kind === "TUITION" && enrollment?.agreed && enrollment.monthly) || null;

type Choices = {
  form: AddForm;
  /** The catalog book being sold. */
  selling: string | null;
  enrollment: LedgerEnrollment | null;
  /** What the system already knows it costs, suggested while nobody types another amount. */
  price: number | null;
  cents: number | null;
  asksPayer: boolean;
  /** The sales of this same book to the student. */
  sold: Ledger["details"]["soldBooks"];
};
export function choicesOf(
  { enrollments, details }: Ledger,
  { form, books }: { form: AddForm; books: Books },
): Choices {
  const { choice, due } = form;
  const selling = form.kind === "MATERIAL" ? form.book.stageId : null;
  const enrollment =
    choice === null
      ? suggestEnrollment(enrollments, due)
      : (enrollments.find(({ id }) => id === choice) ?? null);
  const contractId = enrollment?.contractId ?? null;
  const price = selling ? books.priceOf(selling, contractId) : knownAmount(form.kind, enrollment);
  return {
    form,
    selling,
    enrollment,
    price,
    cents: form.cents === undefined ? price : form.cents,
    // A contract already says who pays; anything else may be of another person.
    asksPayer: !contractId,
    sold: selling ? details.soldBooks.filter((sale) => sale.stageId === selling) : [],
  };
}

export type Work = Choices & {
  added: Addition;
  /** The fee that the contract already has. */
  fee: Charge | null;
  times: number;
  next: LedgerFacts;
  /** Where the amount came from, and what is left of it when paid on time. */
  source: string | null;
  /** Why the amount cannot be charged with what was agreed for the enrollment. */
  over: string | null;
  /** Why it cannot be charged in that many times. */
  wrongTimes: string | null;
};
export function workOf(
  ledger: Ledger,
  {
    choices,
    newId,
    today,
    isAgreed,
  }: {
    choices: Choices;
    newId: (index: number) => string;
    today: string;
    isAgreed: Books["isAgreed"];
  },
): Work {
  const { form, enrollment, cents, price, asksPayer, sold } = choices;
  const { kind } = form;
  const added = additionOf(form, {
    newId,
    enrollment,
    today,
    cents,
    seenPrice: price,
    soldBefore: sold.map(({ orderId }) => orderId),
    asksPayer,
    known: ledger.details.payer,
  });
  const next = withAddition(ledger, {
    ...added,
    enrollmentId: kind === "TUITION" ? (enrollment?.id ?? null) : null,
    apart: newId(APART),
  });
  const fee = feeOf(ledger, { kind, enrollment });
  const unfit = fee ? null : unfitCharge(ledger, next);
  return {
    ...choices,
    added,
    fee,
    times: timesOf(form),
    next,
    ...amountWords(unfit, () => sourceOf(next, { choices, first: added.rows[0], isAgreed })),
    wrongTimes:
      added.free || isCounted(form)
        ? null
        : formatMessage(
            form.count === "" || isWhole(form.count)
              ? copyPt.ledgerTimesRange
              : copyPt.ledgerTimesWhole,
            mostTimes(kind),
          ),
  };
}

/** Under the amount there is why it does not fit or where it came from, never both. */
const amountWords = (
  unfit: UnfitCharge | null,
  source: () => string | null,
): Pick<Work, "source" | "over"> =>
  unfit ? { source: null, over: unfitWords(unfit) } : { source: source(), over: null };

type Source = { choices: Choices; first: Charge | undefined; isAgreed: Books["isAgreed"] };
function sourceOf(next: LedgerFacts, { choices, first, isAgreed }: Source): string | null {
  const { cents, price, selling, enrollment } = choices;
  if (!cents) return null;
  let from: string | null = null;
  if (cents === price) {
    from = copyPt.ledgerAmountAgreed;
    if (selling)
      from = isAgreed(selling, enrollment?.contractId ?? null)
        ? copyPt.ledgerAmountOfPlan
        : copyPt.ledgerAmountOfBook;
  }
  const row = next.charges.find(({ id }) => id === first?.id);
  // As if nothing had been received yet, since that is what the amount stands for.
  const onTime = row ? expectedOn(accountOf(next, { ...row, receipts: [] }), row.due).total : cents;
  return (
    [from, onTime < cents && formatMessage(copyPt.ledgerAmountOnTime, money(onTime))]
      .filter(Boolean)
      .join(" ") || null
  );
}

const eachOf = ({ added: { rows }, cents }: Work): string => money(rows[0]?.cents ?? cents ?? 0);
function partsWords(work: Work): string {
  const { rows } = work.added;
  const each = eachOf(work);
  // The cents that do not divide fall on the last one.
  const last = rows.at(-1)?.cents ?? 0;
  return work.times > 1 && last !== rows[0]?.cents
    ? formatMessage(copyPt.ledgerPartsUneven, work.times - 1, each, money(last))
    : formatMessage(copyPt.ledgerParts, work.times, each);
}

/** What may change the decision to add it. */
export function warningsOf(ledger: Ledger, { form, sold, enrollment, next }: Work): string[] {
  const [last] = sold;
  // Only a tuition takes the period along, which nobody would look for here.
  const end = next.enrollments.find(({ id }) => id === enrollment?.id)?.end;
  return [
    last && formatMessage(copyPt.ledgerBookAnother, date(last.on)),
    form.kind === "TUITION" &&
      hasFullScholarship(ledger, enrollment) &&
      copyPt.ledgerSponsoredTuition,
    enrollment &&
      end &&
      end !== enrollment.end &&
      formatMessage(copyPt.ledgerStretches, date(enrollment.end), date(end)),
  ].filter((text) => typeof text === "string");
}

/** What is missing, what is left or what the installments add up to. */
export function sentenceOf(work: Work, known: Payer | null): string | null {
  const { form, cents, asksPayer, fee, times } = work;
  const { rows, total } = work.added;
  // Said only once there is an amount, when the button would otherwise be off without a word.
  const missing =
    cents === null || fee
      ? null
      : missingIn(form, { cents, asksPayer, payer: payerOf(form, { known }) });
  if (missing !== null) return missing;
  const left = leftOf(work);
  if (left > 0) return formatMessage(copyPt.ledgerAddLeft, money(left));
  // The amount is of each installment: the whole is said beside the button, before it counts.
  return times > 1 && total > 0
    ? formatMessage(copyPt.ledgerAddTotal, partsWords(work), money(total), date(rows.at(-1)?.due))
    : null;
}
/** What the money that already came leaves in the first charge. */
function leftOf({ added: { paid }, next }: Work): number {
  const first = paid && next.charges.find(({ id }) => id === paid.chargeId);
  return first ? balanceOf(accountOf(next, first)) : 0;
}

/** What the history tells of it. */
export function didWords(work: Work): string {
  const { kind, book, due } = work.form;
  const { rows, total, free } = work.added;
  if (free) return formatMessage(copyPt.ledgerDidGiveBook, book.name);
  const what = nameOf(
    { kind, description: rows[0]?.description ?? book.name, enrollmentId: rows[0]?.enrollmentId },
    work.next,
  );
  return work.times > 1
    ? formatMessage(copyPt.ledgerDidAddMany, what, partsWords(work), money(total), date(due))
    : formatMessage(copyPt.ledgerDidAdd, what, eachOf(work), date(due));
}

type Lacks = { cents: number; asksPayer: boolean; payer: Payer | null };
/** The first thing still to be answered, said beside a button that is off. */
function missingIn(form: AddForm, { cents, asksPayer, payer }: Lacks): string | null {
  const { kind } = form;
  const words = kind === "MATERIAL" ? bookLacks(form, cents) : null;
  if (words) return words;
  if (kind === "OTHER" && !form.description.trim()) return copyPt.chargeWhatMissing;
  return asksPayer ? payerLacks(payer) : null;
}
function bookLacks(form: AddForm, cents: number): string | null {
  const { book, pct } = form;
  if (!book.stageId) return book.name.trim() ? null : copyPt.chooseTheBook;
  if (cents !== 0 && pct === null) return null;
  if (cents > 0 && pctOf(form) === null) return copyPt.ledgerPctMissing;
  return form.reason.trim() ? null : copyPt.enterTheReasonForTheScholarship;
}
