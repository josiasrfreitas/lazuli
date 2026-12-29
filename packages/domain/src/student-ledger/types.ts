import type { SettlementHistory } from "../settlement-corrections.js";

/** The money of one student, as the finance page reads it and as a save writes it back. */
export type LedgerKind = "TUITION" | "ENROLLMENT_FEE" | "MATERIAL" | "OTHER";
export type TermName = "lateFee" | "interest" | "punctuality" | "discount";
/** In cents. `null` was never agreed; `0` was agreed as "none". */
export type LedgerTerms = Record<TermName, number | null>;
export type Receipt = {
  id: string;
  on: string;
  cents: number;
  method: string | null;
  /** Given back before the due date was corrected: the charge is as if it had never come in. */
  uncounted?: number | undefined;
  /** What staff call the discount of what this money left missing. */
  forgivenTitle?: string | undefined;
};
export type Credit = { from: string; cents: number };

/** What the received money was for. It is written once, when the money is registered. */
export type Settled = {
  /** Discount for paying on time that was honoured. */
  punctual: number;
  lateFee: number;
  interest: number;
  /** What was missing and nobody will ask for. */
  forgiven: number;
  /** Came in above everything that was due. */
  excess: number;
  /** Late fee and interest a short payment did not reach; they are still owed. */
  pending: number;
};

/** The school gave more time. The interest up to that day is kept, and starts again later. */
export type Extended = {
  /** The day it was given. */
  on: string;
  /** Interest until then. A short payment moves it to `settled.pending`. */
  owed: number;
  /** Interest counts again from this day. */
  from: string;
  /** Late fee and interest given up on that day; absent when nothing was. */
  forgiven?: number | undefined;
};

export type Charge = {
  id: string;
  kind: LedgerKind;
  description: string;
  enrollmentId: string | null;
  due: string;
  /** The day of the month it really falls on, while a short month holds it back. */
  ofDay?: number | undefined;
  cents: number;
  /** What this charge has of its own. Absent follows the enrollment; `null` is without it. */
  own: { [name in TermName]?: number | null | undefined };
  /** What staff call the discount in `own`; one given before titles has none. */
  discountTitle?: string | undefined;
  credits: Credit[];
  receipts: Receipt[];
  settled: Settled | null;
  canceled: boolean;
  /** Of a canceled charge of a book: the debt is forgiven and the student keeps the book. */
  bookKept?: true | undefined;
  /** Written down after the fact. The terms of the agreement apply all the same. */
  past: boolean;
  extended?: Extended | null | undefined;
};

/** A class the student attends from a day on. Changing class never touches the installments. */
export type ClassStay = {
  id: string;
  classId: string;
  name: string;
  from: string;
  /** The day the student left it, when they did. */
  to: string | null;
};
/** Terms by the date they start to apply; `null` is the beginning of the enrollment. */
export type TermRule = { from: string | null; terms: LedgerTerms };

/** A period of the student in the school. Its classes and its agreement may come later. */
export type LedgerEnrollment = {
  id: string;
  contractId: string | null;
  classes: ClassStay[];
  agreed: boolean;
  start: string;
  end: string;
  /** The day of the month the end really falls on, while a short month holds it back. */
  endOfDay?: number | undefined;
  endedOn: string | null;
  /** By total, only the average installment, which the terms are over. */
  monthly: number | null;
  /** Agreed by the total of the course: it is the sum of the installments, which may differ. */
  byTotal?: true | undefined;
  /** Tuitions it had before, so an installment left behind can still follow. */
  former: number[];
  rules: TermRule[];
  risk: boolean;
  credits: Credit[];
};

export type LedgerFacts = {
  enrollments: LedgerEnrollment[];
  charges: Charge[];
  /** By charge, every dated fact the server charges by. Never part of a save. */
  timelines?: Record<string, SettlementHistory> | undefined;
};

export const NO_TERMS: LedgerTerms = {
  lateFee: null,
  interest: null,
  punctuality: null,
  discount: null,
};
export const TERM_NAMES: readonly TermName[] = ["lateFee", "interest", "punctuality", "discount"];
export const NOTHING_SETTLED: Settled = {
  punctual: 0,
  lateFee: 0,
  interest: 0,
  forgiven: 0,
  excess: 0,
  pending: 0,
};
