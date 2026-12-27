import { splitPrincipal } from "@lazuli/domain";
import {
  addMonths,
  type Charge,
  type LedgerEnrollment,
  type LedgerFacts,
  type LedgerKind,
} from "@lazuli/domain/student-ledger";
import type { BookChoice } from "./books";
import type { Payer } from "./payer-pick";
import type { LedgerExtras } from "./use-ledger-saving";

const MAX = 60;
const MAX_BOOK = 12;
/** The shortest reason the API takes for a scholarship. */
const REASON = 3;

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
  payer: Payer | null;
  /** Why the book costs nothing. */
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
  needsPayer: boolean;
};

export function timesOf({ kind, count }: Pick<AddForm, "kind" | "count">): number {
  return Math.min(kind === "MATERIAL" ? MAX_BOOK : MAX, Math.max(1, Number(count) || 1));
}

export function additionOf(form: AddForm, scope: Scope): Addition {
  const { kind, book, due, payer } = form;
  const { enrollment, needsPayer } = scope;
  const cents = scope.cents ?? 0;
  const isBook = kind === "MATERIAL";
  const free = isBook && book.stageId !== null && scope.cents === 0;
  const times = timesOf(form);
  const amounts = isBook
    ? splitPrincipal(cents, times)
    : Array.from({ length: times }, () => cents);
  const rows =
    free || !due ? [] : amounts.map((part, index) => chargeOf(form, scope, [part, index]));
  const reason = form.reason.trim();
  const named = !isBook || book.stageId !== null || book.name.trim() !== "";
  const priced = free ? reason.length >= REASON : cents >= (isBook ? times : 1);
  return {
    rows,
    total: rows.reduce((sum, row) => sum + row.cents, 0),
    free,
    outside:
      enrollment !== null &&
      kind !== "TUITION" &&
      rows.some((row) => row.due < enrollment.start || row.due > enrollment.end),
    extras: {
      ...(isBook &&
        book.stageId && {
          books: [
            {
              stageIds: [book.stageId],
              chargeIds: rows.map(({ id }) => id),
              seenPriceCents: scope.seenPrice,
              ...(free && { scholarshipAgreement: reason }),
            },
          ],
        }),
      ...(needsPayer && payer && { payerId: payer.id }),
    },
    ready: due !== "" && named && priced && (!needsPayer || payer !== null),
  };
}

function chargeOf(
  form: AddForm,
  { newId, enrollment, today }: Scope,
  [cents, index]: [number, number],
): Charge {
  const { kind, description, book, paid, on, received, method } = form;
  const due = addMonths(form.due, index);
  return {
    id: newId(index + 1),
    kind,
    description: (kind === "MATERIAL" ? book.name : description).trim(),
    enrollmentId: enrollment?.id ?? null,
    due,
    cents,
    own: {},
    credits: [],
    // Only the first one: a row of installments is paid month by month.
    receipts:
      paid && index === 0
        ? [{ id: newId(0), on: on || due, cents: received ?? cents, method }]
        : [],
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
