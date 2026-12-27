import { z } from "zod";
import { civilDateSchema } from "./civil-date.js";
import { orderKindSchema, paymentMethodSchema } from "./finance.js";

const MAX_CENTS = 2_147_483_647;
const MAX_TEXT = 120;
const MAX_SENTENCE = 500;
const MAX_ROWS = 500;
const MAX_ENROLLMENTS = 50;
const MAX_CLASSES = 20;
const id = z.string().uuid();
const cents = z.number().int().nonnegative().max(MAX_CENTS);

/** Null was never agreed; zero was agreed as "none". Every term is money, never a percentage. */
const termsSchema = z
  .object({
    lateFee: cents.nullable(),
    /** For thirty days; the days late are charged in proportion. */
    interest: cents.nullable(),
    punctuality: cents.nullable(),
    discount: cents.nullable(),
  })
  .strict();

const classStaySchema = z
  .object({ id, classId: id, name: z.string(), from: civilDateSchema })
  .strict();

/**
 * A period of the student in the school. No part is mandatory: without `classes` it has no class
 * yet, and with `agreed` false it has no contract yet.
 */
export const ledgerEnrollmentSchema = z
  .object({
    id,
    classes: z.array(classStaySchema).max(MAX_CLASSES),
    agreed: z.boolean(),
    start: civilDateSchema,
    end: civilDateSchema,
    endedOn: civilDateSchema.nullable(),
    /** Null while unknown, and for a full scholarship. */
    monthly: cents.nullable(),
    /** Tuitions agreed before, oldest first: installments still at one of them follow a change. */
    former: z.array(cents),
    /** Terms by the first due date they rule; `from` null is the beginning of the enrollment. */
    rules: z.array(z.object({ from: civilDateSchema.nullable(), terms: termsSchema }).strict()),
    risk: z.boolean(),
    /** Overpaid and with no open charge left to take it: it is to be given back. */
    credit: cents,
  })
  .strict();

const receiptSchema = z
  .object({ id, on: civilDateSchema, cents, method: paymentMethodSchema.nullable() })
  .strict();

/** What the received money was for, written when it is registered and never worked out again. */
const settledSchema = z
  .object({
    punctual: cents,
    lateFee: cents,
    interest: cents,
    forgiven: cents,
    /** Above everything that was due, with no other destination. */
    excess: cents,
  })
  .strict();

/** One due date: an installment of tuition or of a book, a fee, or anything else. */
export const ledgerChargeSchema = z
  .object({
    id,
    kind: orderKindSchema,
    description: z.string().trim().max(MAX_TEXT),
    enrollmentId: id.nullable(),
    due: civilDateSchema,
    /** The agreed amount, before any discount, late fee or interest. */
    cents,
    /** Terms of this charge alone; an absent one follows the enrollment. */
    own: termsSchema.partial(),
    /** Overpaid on another charge and taken off this one. Kept apart from an agreed discount. */
    credit: cents,
    receipts: z.array(receiptSchema),
    settled: settledSchema.nullable(),
    canceled: z.boolean(),
    /** Written after the fact: no late fee or interest by itself. */
    past: z.boolean(),
  })
  .strict();

/** Both sides of a saved change: the history reads them, and undoing needs no other request. */
const ledgerChangeSchema = z
  .object({
    id,
    at: z.string().datetime(),
    text: z.string(),
    undone: z.boolean(),
    enrollments: z.array(
      z
        .object({
          id,
          before: ledgerEnrollmentSchema.nullable(),
          after: ledgerEnrollmentSchema.nullable(),
        })
        .strict(),
    ),
    charges: z.array(
      z
        .object({
          id,
          before: ledgerChargeSchema.nullable(),
          after: ledgerChargeSchema.nullable(),
        })
        .strict(),
    ),
  })
  .strict();

export const studentLedgerSchema = z
  .object({
    studentId: id,
    today: civilDateSchema,
    /** Changes with anything below; a write that read an older one is refused. */
    version: z.string().min(1),
    enrollments: z.array(ledgerEnrollmentSchema),
    charges: z.array(ledgerChargeSchema),
    /** Oldest first. */
    changes: z.array(ledgerChangeSchema),
    /** What the panels offer, so opening one asks nothing from the server. */
    classes: z.array(z.object({ id, name: z.string() }).strict()),
    methods: z.array(z.object({ code: paymentMethodSchema, name: z.string() }).strict()),
  })
  .strict();

export const studentLedgerInputSchema = z.object({ studentId: id }).strict();

/** The whole result of one task, exactly as the list previewed it. All of it is saved, or none. */
export const saveStudentLedgerInputSchema = z
  .object({
    studentId: id,
    commandId: id,
    version: z.string().min(1),
    /** The sentence kept in the history of changes. */
    text: z.string().trim().min(1).max(MAX_SENTENCE),
    enrollments: z
      .object({
        put: z.array(ledgerEnrollmentSchema).max(MAX_ENROLLMENTS),
        remove: z.array(id).max(MAX_ENROLLMENTS),
      })
      .strict(),
    charges: z
      .object({
        put: z.array(ledgerChargeSchema).max(MAX_ROWS),
        remove: z.array(id).max(MAX_ROWS),
      })
      .strict(),
  })
  .strict();

/** Undoes a change, or redoes one that was undone; `SINCE` goes back to before it. */
export const revertStudentLedgerInputSchema = z
  .object({
    studentId: id,
    commandId: id,
    version: z.string().min(1),
    changeId: id,
    reach: z.enum(["ONLY", "SINCE"]),
  })
  .strict();

export type LedgerEnrollment = z.infer<typeof ledgerEnrollmentSchema>;
export type LedgerCharge = z.infer<typeof ledgerChargeSchema>;
export type StudentLedger = z.infer<typeof studentLedgerSchema>;
export type SaveStudentLedgerInput = z.infer<typeof saveStudentLedgerInputSchema>;
export type RevertStudentLedgerInput = z.infer<typeof revertStudentLedgerInputSchema>;
