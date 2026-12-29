import { priceAfterDiscountCents, splitPrincipal } from "@lazuli/domain";
import {
  addMonths,
  type Charge,
  type LedgerEnrollment,
  type LedgerFacts,
  type LedgerKind,
  type Receipt,
} from "@lazuli/domain/student-ledger";
import { isWhole } from "./whole-number";
import type { BookChoice } from "./books";
import { payerExtras, payerLacks, type Payer } from "./payer";
import type { LedgerExtras } from "./use-ledger-saving";

const MAX = 60;
const MAX_BOOK = 12;
/** The shortest reason the API takes for a scholarship. */
const REASON = 3;
const FULL = 100;

export type AddForm = {
  kind: LedgerKind;
  description: string;
  book: BookChoice;
  /** Undefined follows the price of the book; null was cleared. */
  cents: number | null | undefined;
  due: string;
  count: string;
  /** Null follows the due date. */
  choice: string | null;
  /** Undefined follows who already pays for this student. */
  payer: Payer | null | undefined;
  /** Part of the price of a book that is not charged; null while nobody asks for it. */
  pct: string | null;
  /** Why the book costs less, or nothing. */
  reason: string;
  paid: boolean;
  /** Empty and null follow the charge. */
  on: string;
  received: number | null;
  method: string | null;
};
export type Addition = {
  rows: Charge[];
  /** A book is priced whole and split; anything else is so much each time. */
  total: number;
  /** The first one was already paid. */
  paid: (Receipt & { chargeId: string }) | null;
  /** A catalog book given for free leaves no charge behind. */
  free: boolean;
  /** Written outside the period of the enrollment it belongs to. */
  outside: boolean;
  extras: LedgerExtras;
  ready: boolean;
};
type Scope = {
  newId: (index: number) => string;
  enrollment: LedgerEnrollment | null;
  today: string;
  /** What is charged once the price of the book is counted in. */
  cents: number | null;
  /** What the screen said the book costs; the server refuses it when it changed. */
  seenPrice: number | null;
  /** The newest sale of this book to the student, seen before selling another. */
  soldBefore: readonly string[];
  /** Neither the contract says who pays, nor may it be left out. */
  asksPayer: boolean;
  /** Who already pays for this student. */
  known: Payer | null;
};

type Count = Pick<AddForm, "kind" | "count">;
export const mostTimes = (kind: LedgerKind): number => (kind === "MATERIAL" ? MAX_BOOK : MAX);
/** Whether it can be charged in as many times as it is written. */
export const isCounted = ({ kind, count }: Count): boolean =>
  isWhole(count) && Number(count) >= 1 && Number(count) <= mostTimes(kind);
export function timesOf({ kind, count }: Count): number {
  return Math.min(mostTimes(kind), Math.max(1, (isWhole(count) && Number(count)) || 1));
}

/** A book goes along with the next tuition; without one, and for anything else, it is today. */
export function dueOf(
  { charges }: LedgerFacts,
  { kind, today }: { kind: LedgerKind; today: string },
): string {
  if (kind !== "MATERIAL") return today;
  const ahead = charges.filter(
    (row) => row.kind === "TUITION" && !row.canceled && row.due >= today,
  );
  return (
    ahead.map(({ due }) => due).toSorted((left, right) => left.localeCompare(right))[0] ?? today
  );
}

/** The scholarship as a number; null while it is not one. */
export function pctOf({ pct }: Pick<AddForm, "pct">): number | null {
  if (pct === null || !/^\d{1,3}(?:,\d{1,4})?$/u.test(pct.trim())) return null;
  const share = Number(pct.replace(",", "."));
  return share > 0 && share <= FULL ? share : null;
}

type Price = { left: number; free: boolean; share: number | null };
/** What a catalog book still charges once its scholarship is taken off. */
function priceOf(form: AddForm, cents: number | null): Price {
  const listed = form.kind === "MATERIAL" && form.book.stageId !== null;
  const share = listed && cents ? pctOf(form) : null;
  const free = listed && (cents === 0 || share === FULL);
  if (free) return { left: 0, free, share: null };
  return { left: share ? priceAfterDiscountCents(cents ?? 0, share) : (cents ?? 0), free, share };
}

function isPriced(form: AddForm, { left, free, share }: Price): boolean {
  const explained = form.reason.trim().length >= REASON;
  if (free) return explained;
  if (form.kind !== "MATERIAL") return left > 0;
  if (form.pct !== null && form.book.stageId !== null && (share === null || !explained))
    return false;
  return left >= timesOf(form);
}

function isNamed({ kind, book, description }: AddForm): boolean {
  if (kind === "MATERIAL") return book.stageId !== null || book.name.trim() !== "";
  return kind !== "OTHER" || description.trim() !== "";
}

/** Who pays: chosen here, or whoever already does. */
export const payerOf = (
  { payer }: Pick<AddForm, "payer">,
  { known }: Pick<Scope, "known">,
): Payer | null => (payer === undefined ? known : payer);

/** The server already knows whoever pays for this student. */
function anotherPayer(form: AddForm, scope: Scope): LedgerExtras {
  const payer = payerOf(form, scope);
  return payer && !payer.fresh && payer.id === scope.known?.id ? {} : payerExtras(payer);
}

/** How a scholarship, of all or of part of the price, is said to the server. */
function scholarshipOf(
  form: AddForm,
  { scope, price }: { scope: Scope; price: Price },
): Partial<NonNullable<LedgerExtras["books"]>[number]> {
  const scholarshipAgreement = form.reason.trim();
  return {
    ...(price.free && { enrollmentId: scope.enrollment?.id ?? null, scholarshipAgreement }),
    ...(price.share !== null && {
      scholarshipPct: price.share,
      scholarshipAgreement,
      priceCents: scope.cents ?? 0,
    }),
  };
}

/** The books, the sale and the payer, said beside the charges. */
function extrasOf(
  form: AddForm,
  { scope, rows, price }: { scope: Scope; rows: Charge[]; price: Price },
): LedgerExtras {
  const chargeIds = rows.map(({ id }) => id);
  const { stageId } = form.book;
  const extras: LedgerExtras = scope.asksPayer ? anotherPayer(form, scope) : {};
  // Several installments of the same thing are one sale; monthly tuitions stand each on its own.
  if (form.kind === "OTHER" && rows.length > 1) extras.sales = [{ chargeIds }];
  if (form.kind === "MATERIAL" && stageId)
    extras.books = [
      {
        stageIds: [stageId],
        chargeIds,
        seenPriceCents: scope.seenPrice,
        ...(scope.soldBefore.length > 0 && { soldBeforeIds: [...scope.soldBefore] }),
        ...scholarshipOf(form, { scope, price }),
      },
    ];
  return extras;
}

function isReady(form: AddForm, { scope, price }: { scope: Scope; price: Price }): boolean {
  return (
    form.due !== "" &&
    (price.free || isCounted(form)) &&
    isNamed(form) &&
    isPriced(form, price) &&
    (!scope.asksPayer || payerLacks(payerOf(form, scope)) === null)
  );
}

export function additionOf(form: AddForm, scope: Scope): Addition {
  const { kind, due } = form;
  const { enrollment } = scope;
  const price = priceOf(form, scope.cents);
  const times = timesOf(form);
  const amounts =
    kind === "MATERIAL"
      ? splitPrincipal(price.left, times)
      : Array.from({ length: times }, () => price.left);
  const rows =
    price.free || !due || !isCounted(form)
      ? []
      : amounts.map((part, index) => chargeOf(form, { scope, part, index }));
  return {
    rows,
    paid: paidOf(form, { scope, first: rows[0] }),
    total: rows.reduce((sum, row) => sum + row.cents, 0),
    free: price.free,
    outside:
      enrollment !== null &&
      kind !== "TUITION" &&
      rows.some((row) => row.due < enrollment.start || row.due > enrollment.end),
    extras: extrasOf(form, { scope, rows, price }),
    ready: isReady(form, { scope, price }),
  };
}

/** Only the first one: a row of installments is paid month by month. */
function paidOf(
  { paid, on, received, method }: AddForm,
  { scope: { newId, today }, first }: { scope: Scope; first: Charge | undefined },
): Addition["paid"] {
  if (!paid || !first) return null;
  return {
    chargeId: first.id,
    id: newId(0),
    on: on || paidOn(first.due, today),
    cents: received ?? first.cents,
    method,
  };
}
/** The day suggested for money that already came in: it cannot be ahead of today. */
export const paidOn = (due: string, today: string): string => (due < today ? due : today);

function chargeOf(
  form: AddForm,
  { scope, part, index }: { scope: Scope; part: number; index: number },
): Charge {
  const { newId, enrollment, today } = scope;
  const { kind, description, book } = form;
  const due = addMonths(form.due, index);
  return {
    id: newId(index + 1),
    kind,
    description: (kind === "MATERIAL" ? book.name : description).trim(),
    enrollmentId: enrollment?.id ?? null,
    due,
    cents: part,
    own: {},
    credits: [],
    receipts: [],
    settled: null,
    canceled: false,
    past: due < today,
  };
}

/** A contract has one enrollment fee; a second one is the first, changed. */
export function feeOf(
  { charges }: LedgerFacts,
  { kind, enrollment }: { kind: LedgerKind; enrollment: LedgerEnrollment | null },
): Charge | null {
  if (kind !== "ENROLLMENT_FEE" || !enrollment?.agreed) return null;
  return (
    charges.find(
      (row) => row.kind === kind && !row.canceled && row.enrollmentId === enrollment.id,
    ) ?? null
  );
}
