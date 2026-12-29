import type { SettlementHistory } from "@lazuli/domain";
import { z } from "zod";
import { civilDateSchema } from "./civil-date.js";
import { continuityMoveSchema } from "./continuity.js";
import { orderKindSchema, payerCreateInputSchema, paymentMethodSchema } from "./finance.js";
import { exitRiskReasonSchema } from "./formation-case.js";
import { studentStatusSchema } from "./student.js";

const MAX_CENTS = 2_147_483_647;
const MAX_TEXT = 120;
/** The longest sentence that the history of changes takes. */
export const MAX_SENTENCE = 500;
const MAX_ROWS = 500;
const MAX_ENROLLMENTS = 50;
const MAX_CLASSES = 20;
const MAX_CARD_TIMES = 99;
const MAX_BOOKS = 20;
const MIN_REASON = 3;
const MAX_AGREEMENT = 5000;
const FULL_PCT = 100;
/** Percentages are stored with four decimal places; less than this would be stored as none. */
const SMALLEST_PCT = 0.0001;
const id = z.string().uuid();
/** What fits beside the amount in the list of charges. */
export const DISCOUNT_TITLE = { min: 3, max: 30 } as const;
const discountTitleSchema = z
  .string()
  .trim()
  .min(DISCOUNT_TITLE.min, "Escreva um título para o desconto avulso.")
  .max(DISCOUNT_TITLE.max, `Use até ${DISCOUNT_TITLE.max} caracteres no título do desconto.`);
const WHOLE_CENTS = "Informe o valor em reais e centavos.";
const cents = z
  .number({ invalid_type_error: WHOLE_CENTS, required_error: "Informe o valor." })
  .int(WHOLE_CENTS)
  .nonnegative("O valor não pode ser negativo.")
  .max(MAX_CENTS, "O valor passa do limite de R$ 21.474.836,47.");

const LONGEST_MONTH = 31;
const dayOfMonthSchema = z.number().int().min(1).max(LONGEST_MONTH);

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

/** Overpaid on the charge `from`; it leaves together with the receipt that made it. */
const creditsSchema = z.array(z.object({ from: id, cents: cents.positive() }).strict());

/** `id` is the link of the student to the class; `to` is the day they left it, if they did. */
const classStaySchema = z
  .object({
    id,
    classId: id,
    name: z.string(),
    from: civilDateSchema,
    to: civilDateSchema.nullable(),
  })
  .strict();

/**
 * A period of the student in the school. No part is mandatory: without `classes` it has no class
 * yet, and with `agreed` false it has no contract yet.
 */
export const ledgerEnrollmentSchema = z
  .object({
    /** An enrollment nobody saved yet has the id of its contract, and keeps it once saved. */
    id,
    /** For signature, printing and the other screens that speak of the contract. */
    contractId: id.nullable(),
    classes: z.array(classStaySchema).max(MAX_CLASSES),
    agreed: z.boolean(),
    start: civilDateSchema,
    end: civilDateSchema,
    /** The day of the month the end really falls on, while a short month holds it back. */
    endOfDay: dayOfMonthSchema.optional(),
    endedOn: civilDateSchema.nullable(),
    /** Null while unknown, and for a full scholarship. */
    monthly: cents.nullable(),
    /** Agreed by the total of the course; `monthly` is then only the average installment. */
    byTotal: z.literal(true).optional(),
    /** Tuitions agreed before, oldest first: installments still at one of them follow a change. */
    former: z.array(cents),
    /** Terms by the first due date they rule; `from` null is the beginning of the enrollment. */
    rules: z.array(z.object({ from: civilDateSchema.nullable(), terms: termsSchema }).strict()),
    risk: z.boolean(),
    /** Overpaid and with no open charge left to take it: it is to be given back. */
    credits: creditsSchema,
  })
  .strict();

const receiptSchema = z
  .object({
    id,
    on: civilDateSchema,
    cents,
    method: paymentMethodSchema.nullable(),
    /** Given back before the due date was corrected: the charge is as if it had never come in. */
    uncounted: cents.optional(),
    /** What staff call the discount of what this money left missing. */
    forgivenTitle: discountTitleSchema.optional(),
  })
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
    /** Late fee and interest a short payment did not reach; they are still owed. */
    pending: cents,
  })
  .strict();

/**
 * More time given to an overdue charge, or its charges negotiated. While it lasts there is no
 * discount for paying on time.
 */
const extendedSchema = z
  .object({
    on: civilDateSchema,
    /** Interest until that day, still owed. Once something is received, `pending` has it. */
    owed: cents,
    /** Interest counts again after this day. */
    from: civilDateSchema,
    /** Late fee and interest given up on that day; absent when nothing was. */
    forgiven: cents.positive().optional(),
  })
  .strict();

/** One due date: an installment of tuition or of a book, a fee, or anything else. */
export const ledgerChargeSchema = z
  .object({
    id,
    kind: orderKindSchema,
    description: z.string().trim().max(MAX_TEXT, `Use até ${MAX_TEXT} caracteres na descrição.`),
    enrollmentId: id.nullable(),
    due: civilDateSchema,
    /** The day of the month it really falls on, while a short month holds it back. */
    ofDay: dayOfMonthSchema.optional(),
    /** The agreed amount, before any discount, late fee or interest. */
    cents,
    /** Terms of this charge alone; an absent one follows the enrollment, null is without it. */
    own: termsSchema.partial(),
    /** What staff call the discount in `own`; one given before titles has none. */
    discountTitle: discountTitleSchema.optional(),
    /** Overpaid on another charge and taken off this one. Kept apart from an agreed discount. */
    credits: creditsSchema,
    receipts: z.array(receiptSchema),
    settled: settledSchema.nullable(),
    extended: extendedSchema.nullable(),
    canceled: z.boolean(),
    /** Of a canceled charge of a book: only the debt is forgiven, and the student keeps the book. */
    bookKept: z.literal(true).optional(),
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
    /** Why its one-off discount was given, when somebody said it. */
    discountReason: z.string().nullable().optional(),
    undone: z.boolean(),
    /** The payer it put on record, who stays there when it is undone. */
    newPayer: z.string().nullable().optional(),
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
    /** Charges of other students the same payment reached; undoing it takes from them too. */
    others: z.array(
      z
        .object({
          studentId: id,
          studentName: z.string(),
          before: ledgerChargeSchema,
          after: ledgerChargeSchema,
        })
        .strict(),
    ),
  })
  .strict();

/** The tuition plan of a contract on the day it was signed. */
const signedPlanSchema = z
  .object({
    count: z.number().int(),
    totalCents: z.number().int(),
    endsOn: civilDateSchema.nullable(),
  })
  .strict();
export type SignedPlan = z.infer<typeof signedPlanSchema>;
/**
 * What was signed, when the plan is another by now; null while they are the same. "unknown" is a
 * contract that changed after it was signed, before anyone kept what was signed.
 */
const signedPlanNowSchema = z.union([signedPlanSchema, z.literal("unknown")]).nullable();
export type SignedPlanNow = z.infer<typeof signedPlanNowSchema>;

const payerSchema = z.object({ id, name: z.string() }).strict();

/** Of a class the student is in or is set to start: what leaving it depends on. */
const openStaySchema = z
  .object({
    leavesFrom: civilDateSchema,
    scheduled: z.boolean(),
    attended: z.boolean(),
    entries: z.array(id),
  })
  .strict();

/** Facts around the money that the page shows and other operations change: never part of a save. */
const ledgerDetailsSchema = z
  .object({
    /** Who pays when nothing says otherwise; null asks for someone. */
    payer: payerSchema.nullable(),
    /** The student's situation, which ending an enrollment can change. */
    status: studentStatusSchema,
    /**
     * By enrollment: the names of its semesters, oldest first. Without any, it is from before the
     * school registered them.
     */
    semesters: z.record(id, z.array(z.string())),
    /** By class stay. */
    openStays: z.record(id, openStaySchema),
    /**
     * By change: the situation the student would go back to by undoing only it, or everything since
     * it. Null keeps the one they have. A change that never moved it is absent.
     */
    returnsTo: z.record(
      id,
      z
        .object({ only: studentStatusSchema.nullable(), since: studentStatusSchema.nullable() })
        .strict(),
    ),
    /**
     * Contracts ended outside this page, newest first. They are no change of its history: whoever
     * undoes one does it by the contract, with `reviewTerminationUndo`.
     */
    endedElsewhere: z.array(
      z
        .object({
          contractId: id,
          enrollmentId: id,
          on: civilDateSchema,
          at: z.string().datetime(),
          kind: z.enum(["WITHDRAWAL", "PAUSE", "COMPLETION"]),
        })
        .strict(),
    ),
    /** By enrollment, for the ones with a contract. */
    contracts: z.record(
      id,
      z
        .object({
          payer: payerSchema,
          signedOn: civilDateSchema.nullable(),
          signatureVersion: z.number().int(),
          signedPlan: signedPlanNowSchema,
          scholarshipPct: z.number(),
          scholarshipAgreement: z.string().nullable(),
        })
        .strict(),
    ),
    /** By receipt: the payment it is part of, which can hold receipts of other charges. */
    payments: z.record(
      id,
      z
        .object({
          id,
          thirdPartyName: z.string().nullable(),
          payerName: z.string(),
          /** Who typed it in, and the day in São Paulo. */
          registeredBy: z.string().nullable(),
          registeredOn: civilDateSchema,
          cardFeeCents: cents,
          proofs: z.array(z.object({ id, fileName: z.string(), contentType: z.string() }).strict()),
          /** The same money also paid other charges, of this student or of others. */
          shared: z.boolean(),
          /** Money of this receipt given back, oldest first, and why. */
          returned: z.array(
            z
              .object({
                id,
                on: civilDateSchema,
                cents,
                method: paymentMethodSchema.nullable(),
                reference: z.string().nullable(),
                reason: z.string().nullable(),
                proofs: z.array(z.object({ id, fileName: z.string() }).strict()),
              })
              .strict(),
          ),
          /** The other student whose page received it, together with a charge of that one. */
          registeredIn: z.object({ studentId: id, studentName: z.string() }).strict().nullable(),
        })
        .strict(),
    ),
    /** By enrollment: its books, fee and other charges in the order they were dragged to. */
    order: z.record(id, z.array(id)),
    /** By charge: what was agreed about the payment of a book. */
    planned: z.record(
      id,
      z
        .object({
          method: paymentMethodSchema.nullable(),
          installments: z.number().int(),
          feePct: z.number(),
          feeCents: cents,
        })
        .strict(),
    ),
    /** By tuition: its number in the order and how many there are, as every screen says it. */
    places: z.record(id, z.object({ at: z.number().int(), of: z.number().int() }).strict()),
    /** By charge that is not a tuition: the sale it is an installment of. */
    sales: z.record(id, id),
    /** By charge, for the ones without a contract: who pays it. */
    chargePayers: z.record(id, payerSchema),
    /** Catalog books the student already has a sale of: the newest one, to be told before another. */
    soldBooks: z.array(
      z.object({ stageId: id, name: z.string(), orderId: id, on: civilDateSchema }).strict(),
    ),
    /** Terms given to one charge, newest first. An undone one stays in the history. */
    agreements: z.array(
      z
        .object({
          id,
          chargeId: id,
          on: civilDateSchema,
          previousDue: civilDateSchema,
          newDue: civilDateSchema.nullable(),
          reductionCents: z.number().int(),
          reason: z.string(),
          actorName: z.string(),
          undone: z.boolean(),
          at: z.string().datetime(),
          /**
           * Of a negotiation made outside this page: the same for all its charges. It is no change
           * of the history here, and it is undone by itself, with `undoTreatment`.
           */
          negotiation: id.nullable(),
        })
        .strict(),
    ),
    /** Charges the import priced by the money received, as they are once that receipt is gone. */
    unmatched: z.record(id, ledgerChargeSchema.pick({ cents: true, own: true })).optional(),
    /** Contracts edited outside the list of changes, oldest first. */
    contractEdits: z
      .array(
        z
          .object({
            id,
            contractId: id,
            enrollmentId: id,
            at: z.string(),
            on: civilDateSchema,
            reason: z.string(),
            /** Each date and amount, "de X para Y"; null when no installment changed. */
            changes: z.string().nullable(),
            undone: z.boolean(),
            /** It only took another edition back, which is where it is told. */
            isUndo: z.boolean(),
            /** The unpaid installments that took the new terms; null when the terms stayed. */
            terms: z.enum(["ALL", "UPCOMING"]).nullable(),
          })
          .strict(),
      )
      .optional(),
    /** Reductions of the tuition of a whole contract, newest first. */
    renegotiations: z.array(
      z
        .object({
          id,
          enrollmentId: id,
          on: civilDateSchema,
          newAmountCents: z.number().int(),
          installmentCount: z.number().int(),
          reason: z.string(),
          actorName: z.string(),
        })
        .strict(),
    ),
  })
  .strict();

/** A dated fact of a charge. `recordedAt` orders the ones of the same day. */
const datedFactSchema = z
  .object({
    date: civilDateSchema,
    amountCents: z.number().int(),
    recordedAt: z.string().optional(),
    sourceId: z.string().optional(),
    waives: z.enum(["newInterest", "everything"]).optional(),
    mark: z.enum(["correction", "punctuality", "forgiven", "lateFee"]).optional(),
  })
  .strict();
const datedFactsSchema = z.array(datedFactSchema);
/**
 * Everything the settlement of a charge is worked out from, with the rate as it was agreed. The
 * page and the server ask the same function of `@lazuli/domain` about it.
 */
const timelineSchema = z
  .object({
    /** Less the discount agreed for any day. */
    nominalCents: z.number().int(),
    /** `dueDate` is the first one: more time given later is in `suspensions`. */
    terms: z
      .object({ dueDate: civilDateSchema, monthlyPct: z.number(), discountPct: z.number() })
      .strict(),
    payments: datedFactsSchema,
    refunds: datedFactsSchema,
    principalAdjustments: datedFactsSchema,
    chargeAdjustments: datedFactsSchema,
    postedInterest: datedFactsSchema,
    suspensions: z.array(
      z
        .object({
          date: civilDateSchema,
          newDueDate: civilDateSchema,
          recordedAt: z.string().optional(),
        })
        .strict(),
    ),
    grantDates: z.array(civilDateSchema),
  })
  .strict();

const ledgerPendingSchema = z
  .object({
    kind: z.enum(["class", "contract"]),
    /** Of the stay in the class, or of the contract. */
    id,
    reason: z.enum([
      "SIMULTANEOUS_CONTRACTS",
      "CONTRACT_WITHOUT_DATES",
      "CONTRACT_DATES_REVERSED",
      "REGISTRATION_DELETED",
      "REGISTRATION_WAITING",
      "REGISTRATION_WITHOUT_CLASS",
      "DATES_REVERSED",
    ]),
    contracts: z.array(id),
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
    /**
     * Still owed on the books by charge, without interest not posted yet. It is the server's own
     * number, kept apart so that it never counts as a change to the charge.
     */
    balances: z.record(id, cents),
    /** By charge: the dated facts its price on any day comes from. Never part of a save. */
    timelines: z.record(id, timelineSchema as z.ZodType<SettlementHistory>),
    /** Classes that no enrollment can claim for certain; "pending" says why. */
    unlinkedClasses: z.array(classStaySchema),
    /** What the linking leaves for a person to decide, by class or by contract. */
    pending: z.array(ledgerPendingSchema),
    details: ledgerDetailsSchema,
    /** Oldest first. */
    changes: z.array(ledgerChangeSchema),
    /** What the panels offer, so opening one asks nothing from the server. */
    classes: z.array(z.object({ id, name: z.string(), semesterId: id }).strict()),
    /** For the name of an enrollment that nobody saved yet. */
    semesters: z.array(
      z.object({ id, name: z.string(), start: civilDateSchema, end: civilDateSchema }).strict(),
    ),
    methods: z.array(
      z
        .object({
          code: paymentMethodSchema,
          name: z.string(),
          /** Takes card installments and the fee of a book. */
          credit: z.boolean(),
        })
        .strict(),
    ),
    /** The school's rates, by number of card installments. */
    cardFees: z.record(z.string(), z.number()),
  })
  .strict();

export const studentLedgerInputSchema = z.object({ studentId: id }).strict();

/** Whether a save or an undo whose answer never came was recorded. */
export const studentLedgerCommandInputSchema = z.object({ studentId: id, commandId: id }).strict();

export const payerOpenChargesInputSchema = z.object({ studentId: id, payerId: id }).strict();

/** Open charges of the other students the same person pays for, oldest first. */
export const payerOpenChargesSchema = z.array(
  z
    .object({
      studentId: id,
      studentName: z.string(),
      /** Of this charge alone; a payment that read an older one is refused. */
      version: z.string().min(1),
      charge: ledgerChargeSchema,
      enrollment: ledgerEnrollmentSchema.nullable(),
      timeline: timelineSchema as z.ZodType<SettlementHistory>,
    })
    .strict(),
);

/** `id` becomes the payment's, for the proofs sent right after the save. */
const paymentGroupSchema = z
  .object({
    id,
    receiptIds: z.array(id).min(1).max(MAX_ROWS),
    thirdPartyName: z.string().trim().min(1).max(MAX_TEXT).optional(),
    /** Only books have a fee; the server finds its amount. */
    card: z
      .object({
        installments: z.number().int().min(1).max(MAX_CARD_TIMES),
        feePct: z.number().min(0).lt(FULL_PCT),
        bearer: z.enum(["SCHOOL", "STUDENT"]),
      })
      .strict()
      .optional(),
  })
  .strict();

/** Without `cents` all of the receipt went back; with it, the receipt stays with what was kept. */
const refundSchema = z
  .object({
    /** Chosen by the page when it still has a proof to send after the save. */
    id: id.optional(),
    receiptId: id,
    on: civilDateSchema,
    method: paymentMethodSchema,
    cents: cents.positive().optional(),
    reference: z.string().trim().max(MAX_TEXT).optional(),
    /** In words, for the history of the charge. */
    reason: z.string().trim().min(1).max(MAX_SENTENCE).optional(),
  })
  .strict();

/** How one installment of a book is expected to come in. Without a fee, the school's rate. */
const plannedPaymentSchema = z
  .object({
    chargeId: id,
    method: paymentMethodSchema,
    installments: z.number().int().min(1).max(MAX_CARD_TIMES),
    feePct: z.number().min(0).lt(FULL_PCT).optional(),
  })
  .strict();

export const LEDGER_CLOSING_REASONS = ["COMPLETED", "DROPPED", "SUSPENDED", "MISTAKE"] as const;
/**
 * Ends one enrollment, or takes a wrong record away. The charges and the last day come in the facts
 * of the save; here is what the facts do not say.
 */
export const ledgerClosingSchema = z
  .object({
    enrollmentId: id,
    reason: z.enum(LEDGER_CLOSING_REASONS),
    on: civilDateSchema,
    /** Classes left on that day; without a day, entries that will not happen. */
    leaving: z
      .array(z.object({ stayId: id, on: civilDateSchema.nullable() }).strict())
      .max(MAX_CLASSES),
  })
  .strict();

/**
 * Books of the catalog sold together with their new charges. Without any charge they are given
 * for free, and say why. A book out of the catalog is only a charge with its name.
 */
const bookSaleSchema = z
  .object({
    stageIds: z
      .array(id)
      .min(1, "Escolha o livro.")
      .max(MAX_BOOKS, `Venda até ${MAX_BOOKS} livros por vez.`),
    chargeIds: z.array(id).max(MAX_ROWS),
    /**
     * What the screen said these books cost: agreed in the contract, or else the school's price.
     * Null when one of them had none. A price that changed since is refused, with the new one.
     */
    seenPriceCents: z
      .number({ required_error: "Atualize a página para ver o preço do livro antes de vender." })
      .int(WHOLE_CENTS)
      .positive("Informe um preço maior que zero.")
      .nullable(),
    /** The sales in `soldBooks` that were seen and confirmed, for books the student already has. */
    soldBeforeIds: z.array(id).max(MAX_BOOKS).optional(),
    /** Of a free sale; any other belongs where its charges do. */
    enrollmentId: id.nullable().optional(),
    /** Part of the price that is not charged; the charges are what is left. */
    scholarshipPct: z
      .number()
      .min(SMALLEST_PCT, "A bolsa é maior que 0%.")
      .lt(FULL_PCT, "Para bolsa de 100%, lance o livro sem cobrança.")
      .optional(),
    scholarshipAgreement: z
      .string()
      .trim()
      .min(MIN_REASON, "Escreva o motivo da bolsa.")
      .max(MAX_AGREEMENT, "Use até 5.000 caracteres.")
      .optional(),
    /** The agreed price before the scholarship; without it, the school's. */
    priceCents: cents.positive("Informe um preço maior que zero.").optional(),
    planned: z.array(plannedPaymentSchema).max(MAX_ROWS).optional(),
  })
  .strict()
  .refine(
    ({ chargeIds, scholarshipPct, scholarshipAgreement }) =>
      (chargeIds.length === 0 || scholarshipPct !== undefined) ===
      (scholarshipAgreement !== undefined),
    { path: ["scholarshipAgreement"], message: "Livro de graça ou com bolsa precisa do motivo." },
  )
  .refine(({ chargeIds, scholarshipPct }) => chargeIds.length > 0 || scholarshipPct === undefined, {
    path: ["scholarshipPct"],
    message: "Livro sem cobrança já é bolsa de 100%.",
  })
  .refine(({ priceCents, scholarshipPct }) => !priceCents || scholarshipPct !== undefined, {
    path: ["priceCents"],
    message: "Sem bolsa, o preço é a soma das parcelas.",
  });

/** New charges that are the installments of one sale; any other new one stands alone. */
const saleSchema = z
  .object({
    chargeIds: z.array(id).min(1).max(MAX_ROWS),
    signedOrderArtifactId: id.optional(),
  })
  .strict();

/**
 * A new enrollment written whole. Its period, classes, terms and charges come in the facts of the
 * save; here is what the facts do not say.
 */
export const ledgerSheetSchema = z
  .object({
    enrollmentId: id,
    /** The enrollment it goes on from. */
    renews: id.optional(),
    agreedOn: civilDateSchema,
    scholarship: z
      .object({
        pct: z.number().min(SMALLEST_PCT, "A bolsa é maior que 0%.").max(FULL_PCT),
        /** The monthly amount before the scholarship. */
        monthly: cents.positive(),
        agreement: z.string().trim().max(MAX_AGREEMENT).optional(),
      })
      .strict()
      .optional(),
    /** Books of the contract still to be bought, by the semester they are for. */
    plannedBooks: z
      .array(
        z
          .object({
            stageId: id,
            semester: z.number().int().min(1).max(MAX_BOOKS),
            cents: cents.positive("Informe um preço maior que zero para o livro.").nullable(),
          })
          .strict(),
      )
      .max(MAX_BOOKS)
      .optional(),
    /** The stage studied in each new class that has no stage of its own. */
    stages: z
      .array(z.object({ stayId: id, stageId: id }).strict())
      .max(MAX_CLASSES)
      .optional(),
    /** The student leaves the class of today for the new one, or for one still being planned. */
    move: continuityMoveSchema.optional(),
    /** Books, fee and other charges as they were dragged; nothing else depends on it. */
    order: z.array(id).max(MAX_ROWS).optional(),
  })
  .strict();

/** The whole result of one task, exactly as the list previewed it. All of it is saved, or none. */
export const saveStudentLedgerInputSchema = z
  .object({
    studentId: id,
    commandId: id,
    version: z.string().min(1),
    /** The sentence kept in the history of changes. */
    text: z.string().trim().min(1).max(MAX_SENTENCE),
    /** Why the one-off discount given here was given. */
    discountReason: z.string().trim().min(1).max(MAX_SENTENCE).optional(),
    enrollments: z
      .object({
        put: z.array(ledgerEnrollmentSchema).max(MAX_ENROLLMENTS),
        remove: z.array(id).max(MAX_ENROLLMENTS),
      })
      .strict(),
    charges: z
      .object({
        put: z
          .array(ledgerChargeSchema)
          .max(MAX_ROWS, `São no máximo ${MAX_ROWS} cobranças por vez. Lance em partes.`),
        remove: z.array(id).max(MAX_ROWS),
      })
      .strict(),
    /** Received in the same payment for other students of the same payer. */
    others: z
      .array(
        z
          .object({
            chargeId: id,
            version: z.string().min(1),
            receipt: receiptSchema,
            settled: settledSchema,
          })
          .strict(),
      )
      .max(MAX_ROWS)
      .optional(),
    /** Receipts paid together; the others are grouped by payer, day and method. */
    payments: z.array(paymentGroupSchema).max(MAX_ROWS).optional(),
    /** Money given back, so the receipt was no mistake. */
    refunds: z.array(refundSchema).max(MAX_ROWS).optional(),
    /** Refunds taken off the books, whatever was given back before or after them. */
    undoneRefunds: z.array(id).max(MAX_ROWS).optional(),
    /** Who pays the new charges, when it is not the contract's payer or the student has none. */
    payerId: id.optional(),
    closing: ledgerClosingSchema.optional(),
    sheet: ledgerSheetSchema.optional(),
    /** The same, for someone who is not on record yet. */
    newPayer: payerCreateInputSchema.optional(),
    /** Someone on record has the same document, and this was confirmed to be somebody else. */
    payerIsAnother: z.literal(true).optional(),
    sales: z.array(saleSchema).max(MAX_ROWS).optional(),
    books: z.array(bookSaleSchema).max(MAX_BOOKS).optional(),
    /** Why the risk of an enrollment that already existed was marked, or how it was closed. */
    risks: z
      .array(
        z
          .object({
            enrollmentId: id,
            reason: exitRiskReasonSchema.optional(),
            narrative: z.string().trim().min(1).max(MAX_SENTENCE).optional(),
          })
          .strict()
          .refine(({ reason, narrative }) => reason !== undefined || narrative !== undefined, {
            message: "Informe o motivo.",
          }),
      )
      .max(MAX_ENROLLMENTS)
      .optional(),
  })
  .strict()
  .refine(({ payerId, newPayer }) => !payerId || !newPayer, {
    path: ["newPayer"],
    message: "Escolha um pagador já cadastrado ou cadastre outro, não os dois.",
  });

/**
 * People on record with a CPF or RG or, when one side has neither, with the same name and e-mail:
 * to be offered before the same person is written again.
 */
export const payersWithDocumentInputSchema = z
  .object({
    documentNumber: z.string().trim().max(MAX_TEXT).optional(),
    /** Compared with the main documents too, as those are with the additional RG on record. */
    additionalRg: z.string().trim().max(MAX_TEXT).optional(),
    name: z.string().trim().max(MAX_TEXT).optional(),
    email: z.string().trim().max(MAX_TEXT).optional(),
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
export type LedgerChange = StudentLedger["changes"][number];
export type PayerOpenCharge = z.infer<typeof payerOpenChargesSchema>[number];
export type PayerOpenChargesInput = z.infer<typeof payerOpenChargesInputSchema>;
export type StudentLedgerCommandInput = z.infer<typeof studentLedgerCommandInputSchema>;
export type SaveStudentLedgerInput = z.infer<typeof saveStudentLedgerInputSchema>;
export type LedgerSheet = z.infer<typeof ledgerSheetSchema>;
export type LedgerClosing = z.infer<typeof ledgerClosingSchema>;
export type RevertStudentLedgerInput = z.infer<typeof revertStudentLedgerInputSchema>;
