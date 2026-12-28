import { purchasedBooks } from "@lazuli/db/material-purchases";
import { remainingAllocationCents } from "./payment-net.js";
import { paidMaterialHistory } from "./student-materials.js";
import { draftBookTerms } from "../draft-book-terms.js";
import { studentPaymentWhere } from "./student-payments-query.js";
import { pendingRenewalWhere } from "./renewal-pending.js";
import { readMaterialNeeds } from "./material-needs.js";
import { isMinorInSaoPaulo } from "../../students/date-rules.js";
import {
  contractPayerRole,
  materialFinalPriceQuote,
  materialInstallmentPlan,
  priceAfterDiscountCents,
  saoPauloDateOnly,
  type ContractSigner,
  type StudentFinanceSummary,
  type StudentContractPreviewInput,
} from "@lazuli/domain";
import { classNow } from "@lazuli/domain/student-ledger";
import type { Prisma } from "@lazuli/db";
import type { ChargeSource, ContractEndingKind, SignedPlanNow } from "@lazuli/validators";
import { chargeDescription, chargeSource } from "./charge-source.js";
import { sql } from "kysely";
import { notFound } from "../../trpc/errors.js";
import { ledgerQuery } from "./installments-query.js";
import { STUDENT_NOT_FOUND_MESSAGE, toDateOnlyString, type FinanceDatabase } from "./shared.js";
import { readStudentPaymentHistory } from "./student-summary-history.js";
import { signedPlans, type contractSignature } from "./signature.js";
import { hasSettlement, terminationKind } from "./termination-snapshot.js";

type LedgerInput = Parameters<typeof ledgerQuery>[0];

export async function readStudentSummary(
  database: FinanceDatabase,
  input: { studentId: string; now: Date },
): Promise<
  StudentFinanceSummary & {
    asOf: string;
    hasPaymentProofs: boolean;
    pendingRenewals: { id: string; startsOn: string | null }[];
    materialNeeds: Awaited<ReturnType<typeof readMaterialNeeds>>;
    contracts: Awaited<ReturnType<typeof readStudentContractTerms>>;
    latestTermination: Awaited<ReturnType<typeof readLatestTermination>>;
  }
> {
  const student = await database.student.findUnique({
    where: { id: input.studentId },
    select: { id: true },
  });
  if (!student) throw notFound(STUDENT_NOT_FOUND_MESSAGE);
  const asOf = saoPauloDateOnly(input.now);
  const query = {
    kysely: database.$kysely,
    businessDate: asOf,
    studentId: input.studentId,
    search: undefined,
  };
  const totals = await readTotals(query);
  const next = await nextDue(query);
  const balances = await ledgerQuery(query).selectFrom("ledger").selectAll().execute();
  const pendingRenewals = await readPendingRenewals(database, { asOf, studentId: input.studentId });
  const hasPaymentProofs = await hasStudentPaymentProofs(database, input.studentId);
  return {
    hasPaymentProofs,
    pendingRenewals: pendingRenewals.map((contract) => ({
      id: contract.id,
      startsOn: contract.startsOn ? toDateOnlyString(contract.startsOn) : null,
    })),
    materialNeeds: await readMaterialNeeds(database, { studentId: input.studentId, asOf }),
    contracts: await readStudentContractTerms(database, {
      studentId: input.studentId,
      balances,
      asOf,
      now: input.now,
    }),
    latestTermination: await readLatestTermination(database, input.studentId),
    ...totals,
    asOf,
    totalCents: totals.receivedCents + totals.outstandingCents,
    debtState: debtState(totals),
    nextDueDate: next?.dueDate ?? null,
    nextDueCents: next?.amountCents ?? 0,
    history: await readStudentPaymentHistory(query),
  };
}

async function hasStudentPaymentProofs(
  database: FinanceDatabase,
  studentId: string,
): Promise<boolean> {
  const entry = await database.paymentEntry.findFirst({
    where: { ...studentPaymentWhere(studentId), proofs: { some: { deletedAt: null } } },
    select: { id: true },
  });
  return entry !== null;
}

function readPendingRenewals(
  database: FinanceDatabase,
  { asOf, studentId }: { asOf: string; studentId: string },
): Promise<{ id: string; startsOn: Date | null }[]> {
  return database.contract.findMany({
    where: { ...pendingRenewalWhere(asOf), studentId },
    select: { id: true, startsOn: true },
    orderBy: [{ endsOn: "asc" }, { id: "asc" }],
  });
}

async function nextDue(
  query: LedgerInput,
): Promise<{ dueDate: string; amountCents: number } | undefined> {
  return ledgerQuery(query)
    .selectFrom("ledger")
    .select("dueDate")
    .select(sql<number>`sum("collectibleBalanceCents")::double precision`.as("amountCents"))
    .where("collectibleBalanceCents", ">", 0)
    .where("status", "!=", "OVERDUE")
    .groupBy("dueDate")
    .orderBy("dueDate", "asc")
    .limit(1)
    .executeTakeFirst();
}

async function readTotals(
  input: LedgerInput,
): Promise<
  Pick<
    StudentFinanceSummary,
    | "installmentCount"
    | "receivedCents"
    | "outstandingCents"
    | "overdueCents"
    | "overdueCount"
    | "oldestOverdueDays"
  >
> {
  return ledgerQuery(input)
    .selectFrom("ledger")
    .select([
      sql<number>`count(*)::integer`.as("installmentCount"),
      sql<number>`coalesce(sum("paidAmountCents"), 0)::double precision`.as("receivedCents"),
      sql<number>`coalesce(sum("collectibleBalanceCents"), 0)::double precision`.as(
        "outstandingCents",
      ),
      sql<number>`coalesce(sum("collectibleBalanceCents") filter (where status = 'OVERDUE'), 0)::double precision`.as(
        "overdueCents",
      ),
      sql<number>`count(*) filter (where status = 'OVERDUE' and "collectibleBalanceCents" > 0)::integer`.as(
        "overdueCount",
      ),
      sql<number>`coalesce(max("overdueDays") filter (where status = 'OVERDUE' and "collectibleBalanceCents" > 0), 0)::integer`.as(
        "oldestOverdueDays",
      ),
    ])
    .executeTakeFirstOrThrow();
}

const SEVERE_OVERDUE_DAYS = 30;
function debtState(totals: {
  oldestOverdueDays: number;
  overdueCount: number;
}): StudentFinanceSummary["debtState"] {
  if (totals.oldestOverdueDays > SEVERE_OVERDUE_DAYS) return "SEVERE_OVERDUE";
  return totals.overdueCount > 0 ? "OVERDUE" : "NO_OVERDUE";
}

async function readLatestTermination(
  database: FinanceDatabase,
  studentId: string,
): Promise<{
  contractId: string;
  date: string;
  kind: ContractEndingKind;
  /** Whether anything was left to pay when the contract ended. */
  hasSettlement: boolean;
} | null> {
  const contract = await database.contract.findFirst({
    where: { studentId, deletedAt: null, terminatedAt: { not: null } },
    select: { id: true, terminatedAt: true, terminationSnapshot: true },
    orderBy: [{ terminatedAt: "desc" }, { id: "desc" }],
  });
  return contract?.terminatedAt
    ? {
        contractId: contract.id,
        date: saoPauloDateOnly(contract.terminatedAt),
        kind: terminationKind(contract.terminationSnapshot),
        hasSettlement: hasSettlement(contract.terminationSnapshot),
      }
    : null;
}

type ItemBalance = {
  orderId: string;
  paidAmountCents: number;
  collectibleBalanceCents: number;
  status: string;
};
const classStay = {
  entryDate: true,
  exitDate: true,
  class: { select: { portalClassName: true } },
} satisfies Prisma.EnrollmentSelect;
const studentContractSelect = {
  id: true,
  registration: {
    select: {
      enrollments: {
        where: { enrollment: { deletedAt: null, class: { deletedAt: null } } },
        orderBy: { enrollmentId: "asc" },
        select: { enrollmentId: true, enrollment: { select: classStay } },
      },
    },
  },
  signedOn: true,
  commandId: true,
  scholarshipPct: true,
  scholarshipAgreement: true,
  baseMonthlyAmountCents: true,
  monthlyAmountCents: true,
  interestRatePctMonthly: true,
  cancellationFeePct: true,
  plannedBooks: {
    orderBy: { semester: "asc" },
    select: { stageId: true, stage: { select: { internalCode: true } } },
  },
  student: {
    select: {
      fullName: true,
      documentType: true,
      documentNumber: true,
      birthDate: true,
      guardian: {
        select: { fullName: true, documentType: true, documentNumber: true, deletedAt: true },
      },
      enrollments: {
        where: { deletedAt: null, class: { deletedAt: null } },
        select: classStay,
      },
    },
  },
  payer: { select: { name: true, taxId: true, documentType: true, documentNumber: true } },
  startsOn: true,
  endsOn: true,
  durationMonths: true,
  punctualityDiscountPct: true,
  fixedDiscountCents: true,
  renegotiations: {
    where: { deletedAt: null },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { newAmountCents: true, installmentCount: true, reductionCents: true },
  },
  orders: {
    where: { deletedAt: null, cancelledAt: null },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      commandId: true,
      contractId: true,
      description: true,
      dueDay: true,
      firstDueDate: true,
      principalAmountCents: true,
      kind: true,
      material: {
        select: {
          name: true,
          stageId: true,
          stageCode: true,
          listPriceCents: true,
          scholarshipPct: true,
          scholarshipAgreement: true,
          items: {
            orderBy: { position: "asc" },
            select: { stageId: true, name: true, stageCode: true },
          },
          payment: true,
          quotedInstallments: true,
          quotedInstallmentCents: true,
          chargedAmountCents: true,
          cardFeePct: true,
          cardFeeCents: true,
        },
      },
      installments: {
        where: { deletedAt: null },
        orderBy: { sequenceNumber: "asc" },
        select: {
          plannedPaymentMethod: { select: { name: true } },
          plannedExternalInstallments: true,
          plannedCardFeeCents: true,
          plannedCardFeePct: true,
          dueDate: true,
          amountCents: true,
          waivedAt: true,
          bookKept: true,
          allocations: {
            where: { deletedAt: null, paymentEntry: { deletedAt: null } },
            select: {
              amountCents: true,
              reversals: {
                where: { deletedAt: null, reversal: { deletedAt: null } },
                select: { amountCents: true },
              },
            },
          },
          adjustments: {
            where: {
              deletedAt: null,
              OR: [{ renegotiationId: { not: null } }, { role: "FIXED_DISCOUNT" }],
            },
            select: { amountCents: true, role: true },
          },
        },
      },
    },
  },
} satisfies Prisma.ContractSelect;
type StudentContract = Prisma.ContractGetPayload<{ select: typeof studentContractSelect }>;
type StudentContractView = {
  id: string;
  draftTerms?: ReturnType<typeof draftTerms>;
  /** When it was signed; the file made now is another one, and says so. */
  signature?: Pick<ReturnType<typeof contractSignature>, "date" | "signedPlan">;
  hasDetail: boolean;
  scholarshipPct: number;
  scholarshipAgreement: string | null;
  baseMonthlyAmountCents: number | null;
  monthlyAmountCents: number | null;
  studentName: string;
  payerName: string;
  /** Who the payer is on this record, and whether the student can sign alone. */
  payerRole: ContractSigner;
  studentMinor: boolean;
  startsOn: string | null;
  endsOn: string | null;
  durationMonths: number | null;
  punctualityDiscountPct: number;
  renegotiations?: { newAmountCents: number; installmentCount: number; reductionCents: number }[];
  schedules: {
    id: string;
    dueDay: number | null;
    firstDueDate: string | null;
    totalCents: number;
    plannedPayments?: {
      method: string | null;
      externalInstallments: number;
      dueDate: string;
      amountCents: number;
      feePct: number;
      feeCents: number;
    }[];
    collection: ReturnType<typeof itemCollection>;
    kind: StudentContract["orders"][number]["kind"];
    /** The name of the charge; always filled when the kind is OTHER. */
    description?: string | null;
    /** LINKED was posted on its own; as tuition it keeps the contract's discount and interest. */
    chargeSource?: ChargeSource;
    materialName: string | null;
    material:
      | (Omit<
          NonNullable<StudentContract["orders"][number]["material"]>,
          "cardFeePct" | "scholarshipPct" | "stageCode" | "stageId"
        > & {
          scholarshipPct: number;
          cardFeePct: number | null;
        })
      | null;
    installmentCount: number;
    uniformAmountCents: number | null;
  }[];
};

function studentContractWhere(studentId: string): Prisma.ContractWhereInput {
  return {
    studentId,
    terminatedAt: null,
    deletedAt: null,
    OR: [
      { orders: { some: { deletedAt: null, cancelledAt: null, kind: "TUITION" } } },
      { scholarshipPct: 100 },
      // Agreed here, even before any tuition is posted.
      { commandId: { not: null } },
    ],
  };
}

export async function readContractDraftTerms(
  database: FinanceDatabase,
  { studentId, contractId, now }: { studentId: string; contractId: string; now: Date },
): Promise<DraftTerms> {
  const contract = await database.contract.findFirst({
    where: {
      studentId,
      id: contractId,
      terminatedAt: null,
      deletedAt: null,
      student: { deletedAt: null },
    },
    select: studentContractSelect,
  });
  if (!contract) throw notFound("Contrato não encontrado.");
  // A planned book may have been paid before this contract even when others are bought on it.
  const history =
    contract.plannedBooks.length > 0 ? await paidMaterialHistory(database, { studentId, now }) : [];
  return draftTerms(contract, { asOf: saoPauloDateOnly(now), history });
}

async function readStudentContractTerms(
  database: FinanceDatabase,
  options: {
    studentId: string;
    balances: ItemBalance[];
    asOf: string;
    now: Date;
  },
): Promise<StudentContractView[]> {
  const { studentId, balances } = options;

  const contracts = await database.contract.findMany({
    where: studentContractWhere(studentId),
    select: studentContractSelect,
    orderBy: { startsOn: "desc" },
  });
  const needHistory = contracts.some((row) => row.plannedBooks.length > 0);
  const history = needHistory ? await paidMaterialHistory(database, options) : [];
  const changed = await signedPlans(
    database,
    contracts.map(({ id }) => id),
  );
  return contracts.map((contract) =>
    projectStudentContract(contract, {
      signedPlan: changed.get(contract.id) ?? null,
      balances,
      now: options.now,
      terms: draftTerms(contract, { asOf: options.asOf, history }),
    }),
  );
}

const projectStudentContract = (
  contract: StudentContract,
  {
    balances,
    terms,
    now,
    signedPlan,
  }: {
    balances: ItemBalance[];
    terms: ReturnType<typeof draftTerms>;
    now: Date;
    signedPlan: SignedPlanNow;
  },
): StudentContractView => ({
  signature: { date: contract.signedOn && toDateOnlyString(contract.signedOn), signedPlan },
  draftTerms: terms,
  id: contract.id,
  hasDetail: Boolean(contract.commandId),
  scholarshipPct: Number(contract.scholarshipPct),
  scholarshipAgreement: contract.scholarshipAgreement,
  baseMonthlyAmountCents: contract.baseMonthlyAmountCents,
  monthlyAmountCents: contract.monthlyAmountCents,
  studentName: contract.student.fullName,
  payerName: contract.payer.name,
  payerRole: payerRole(contract),
  studentMinor: isMinorInSaoPaulo({ birthDate: contract.student.birthDate, now }),
  startsOn: contract.startsOn ? toDateOnlyString(contract.startsOn) : null,
  endsOn: contract.endsOn ? toDateOnlyString(contract.endsOn) : null,
  durationMonths: contract.durationMonths,
  punctualityDiscountPct: Number(contract.punctualityDiscountPct ?? 0),
  renegotiations: contract.renegotiations,
  schedules: contract.orders.map((order) => ({
    id: order.id,
    dueDay: order.dueDay,
    firstDueDate: order.firstDueDate ? toDateOnlyString(order.firstDueDate) : null,
    totalCents:
      order.principalAmountCents +
      order.installments.reduce((sum, row) => sum + renegotiatedAdjustment(row), 0),
    ...(order.installments.some((line) => line.plannedExternalInstallments !== null) && {
      plannedPayments: order.installments.flatMap((line) =>
        line.plannedExternalInstallments === null
          ? []
          : [
              {
                // Null when the method is left for the payment registration.
                method: line.plannedPaymentMethod?.name ?? null,
                externalInstallments: line.plannedExternalInstallments ?? 1,
                dueDate: toDateOnlyString(line.dueDate),
                amountCents: line.amountCents,
                feePct: Number(line.plannedCardFeePct),
                feeCents: line.plannedCardFeeCents ?? 0,
              },
            ],
      ),
    }),
    collection: itemCollection(balances.filter((row) => row.orderId === order.id)),
    kind: order.kind,
    description: chargeDescription(order),
    chargeSource: chargeSource(order),
    materialName: order.material?.name ?? null,
    material: order.material
      ? {
          ...order.material,
          scholarshipPct: Number(order.material.scholarshipPct),
          cardFeePct: order.material.cardFeePct === null ? null : Number(order.material.cardFeePct),
        }
      : null,
    installmentCount: order.installments.length,
    uniformAmountCents:
      order.installments.length > 0 &&
      order.installments.every(
        (row) =>
          row.amountCents + renegotiatedAdjustment(row) ===
          order.installments[0]!.amountCents + renegotiatedAdjustment(order.installments[0]!),
      )
        ? order.installments[0]!.amountCents + renegotiatedAdjustment(order.installments[0]!)
        : null,
  })),
});

function payerRole({ payer, student }: StudentContract): ContractSigner {
  const guardian = student.guardian?.deletedAt === null ? student.guardian : null;
  return contractPayerRole(
    { name: payer.name, document: cpf(payer) ?? payer.taxId },
    {
      student: { name: student.fullName, document: cpf(student) },
      guardian: guardian && { name: guardian.fullName, document: cpf(guardian) },
    },
  );
}

/** Only CPFs are comparable: the same person may have an RG on one record and a CPF on the other. */
function cpf(person: {
  documentType: string | null;
  documentNumber: string | null;
}): string | null {
  return person.documentType === "CPF" ? person.documentNumber : null;
}

function renegotiatedAdjustment({ adjustments }: Pick<DraftLine, "adjustments">): number {
  return adjustments
    .filter(({ role }) => role !== "FIXED_DISCOUNT")
    .reduce((sum, { amountCents }) => sum + amountCents, 0);
}

/** What a charge asks for on any day: a cancelled one, nothing; the fixed discount already off. */
function askedCents(line: DraftLine): number | null {
  if (!isAgreed(line)) return null;
  return line.adjustments.reduce((sum, { amountCents }) => sum + amountCents, line.amountCents);
}
type Payment = { dueDate: string | null; cents: number };
const askedPayments = (lines: DraftLine[]): (Payment & { dueDate: string })[] =>
  lines.flatMap((line) => {
    const cents = askedCents(line);
    return cents === null ? [] : [{ dueDate: toDateOnlyString(line.dueDate), cents }];
  });
const totalOf = (payments: Payment[]): number =>
  payments.reduce((sum, { cents }) => sum + cents, 0);

function itemCollection(rows: ItemBalance[]): {
  receivedCents: number;
  balanceCents: number;
  paidCount: number;
  waivedCount: number;
  overdueCount: number;
  count: number;
} {
  return {
    receivedCents: rows.reduce((sum, row) => sum + row.paidAmountCents, 0),
    balanceCents: rows.reduce((sum, row) => sum + row.collectibleBalanceCents, 0),
    paidCount: rows.filter((row) => row.status === "PAID").length,
    waivedCount: rows.filter((row) => row.status === "WAIVED").length,
    overdueCount: rows.filter((row) => row.status === "OVERDUE").length,
    count: rows.length,
  };
}

type DraftTerms = Omit<
  StudentContractPreviewInput,
  | "student"
  | "contractingParty"
  | "issuedOn"
  | "imageClause"
  | "contractualObservations"
  | "materialOffers"
>;
/** Today, or the nearest day of the contract when it is over or still to start. */
function referenceDay({ startsOn, endsOn }: StudentContract, asOf: string): string {
  if (endsOn && toDateOnlyString(endsOn) < asOf) return toDateOnlyString(endsOn);
  if (startsOn && toDateOnlyString(startsOn) > asOf) return toDateOnlyString(startsOn);
  return asOf;
}
/**
 * The class of the contract's own enrollment, the one its page shows: never the class of another
 * period. Contracts from before enrollments existed only have what the student attends that day.
 */
function referenceClass(contract: StudentContract, asOf: string): string | null {
  const reference = referenceDay(contract, asOf);
  if (contract.registration) {
    const classes = contract.registration.enrollments.map(({ enrollmentId, enrollment }) => ({
      id: enrollmentId,
      classId: enrollmentId,
      name: enrollment.class.portalClassName,
      from: toDateOnlyString(enrollment.entryDate),
      to: enrollment.exitDate && toDateOnlyString(enrollment.exitDate),
    }));
    return classNow({ classes }, reference)?.name ?? null;
  }
  const classes = contract.student.enrollments.filter(
    (row) =>
      toDateOnlyString(row.entryDate) <= reference &&
      (!row.exitDate || toDateOnlyString(row.exitDate) > reference),
  );
  return classes.length === 1 ? (classes[0]?.class.portalClassName ?? null) : null;
}
type DraftLine = StudentContract["orders"][number]["installments"][number];
/** Canceled is no longer agreed. A debt forgiven with the book kept, or partly paid, still is. */
const isAgreed = ({ waivedAt, bookKept, allocations }: DraftLine): boolean =>
  waivedAt === null || bookKept || allocations.some((row) => remainingAllocationCents(row) > 0);

/** The document prints the agreed plan, not tuition posted later on its own. */
const agreedTuition = (contract: StudentContract): DraftLine[] =>
  contract.orders
    .filter((row) => row.kind === "TUITION" && row.commandId === null)
    .flatMap(({ installments }) => installments.filter((line) => isAgreed(line)));
const fixedDiscountOf = ({ adjustments }: DraftLine): number =>
  -adjustments
    .filter(({ role }) => role === "FIXED_DISCOUNT")
    .reduce((sum, { amountCents }) => sum + amountCents, 0);

const FULL_SCHOLARSHIP_PCT = 100;
type MonthlyTerms = Pick<
  DraftTerms,
  | "nominalMonthlyCents"
  | "onTimeMonthlyCents"
  | "fixedDiscountCents"
  | "fixedDiscountVaries"
  | "fullScholarship"
>;
/** The same account as the sheet: the fixed discount first, and the on-time one over the rest. */
function monthlyTerms(contract: StudentContract, free: boolean): MonthlyTerms {
  const nominal = contract.monthlyAmountCents;
  if (free)
    return {
      nominalMonthlyCents: 0,
      onTimeMonthlyCents: 0,
      fullScholarship: { monthlyCents: contract.baseMonthlyAmountCents },
    };
  const fixedDiscountCents = contract.fixedDiscountCents ?? 0;
  // Imported contracts may lack the record; one agreed here without it has no such discount.
  const pct = contract.punctualityDiscountPct ?? (contract.commandId ? 0 : null);
  return {
    nominalMonthlyCents: nominal,
    onTimeMonthlyCents:
      nominal === null || pct === null
        ? null
        : priceAfterDiscountCents(Math.max(0, nominal - fixedDiscountCents), Number(pct)),
    ...(fixedDiscountCents > 0 && { fixedDiscountCents }),
    ...(fixedDiscountCents > 0 &&
      agreedTuition(contract).some((line) => fixedDiscountOf(line) !== fixedDiscountCents) && {
        fixedDiscountVaries: true,
      }),
  };
}

type Order = StudentContract["orders"][number];
const soldBooks = ({ material }: Order): { stageId: string; stageCode: string; name: string }[] =>
  material
    ? purchasedBooks(material.items, {
        stageId: material.stageId,
        stageCode: material.stageCode,
        name: material.name,
      })
    : [];

function draftTerms(
  contract: StudentContract,
  { asOf, history }: { asOf: string; history: Awaited<ReturnType<typeof paidMaterialHistory>> },
): DraftTerms {
  const plan = askedPayments(agreedTuition(contract)).toSorted((left, right) =>
    left.dueDate.localeCompare(right.dueDate),
  );
  const free = Number(contract.scholarshipPct) === FULL_SCHOLARSHIP_PCT && totalOf(plan) === 0;
  const tuition = free ? [] : plan;
  const materials = contract.orders.filter((row) => row.kind === "MATERIAL");
  const sales = materials.map((row) => ({
    books: soldBooks(row),
    payments: materialPayments(row),
  }));
  const charged = sales.flatMap(({ books, payments }) =>
    payments?.length ? [{ books: books.map(({ stageCode }) => stageCode), payments }] : [],
  );
  // With every fee canceled there is none on record.
  const fees = contract.orders
    .filter((row) => row.kind === "ENROLLMENT_FEE")
    .flatMap((row) => askedPayments(row.installments));
  return {
    classLabel: referenceClass(contract, asOf),
    ...draftBookTerms({
      contractId: contract.id,
      startsOn: contract.startsOn ? toDateOnlyString(contract.startsOn) : null,
      asOf,
      history,
      planned: contract.plannedBooks,
      sales: sales.flatMap(({ books }) => books),
      payments: sales.map(({ payments }) => payments?.map(({ cents }) => cents) ?? null),
    }),
    ...absentMaterialTerms(contract, materials.length),
    ...(charged.length > 1 && { materialSales: charged }),
    tuitionInstallmentsCents: tuition.map(({ cents }) => cents),
    firstTuitionDueDate: tuition[0]?.dueDate ?? null,
    enrollmentFeeCents: fees.length > 0 ? totalOf(fees) : null,
    ...monthlyTerms(contract, free),
    financialRules: {
      interestPctMonthly:
        contract.interestRatePctMonthly === null ? null : Number(contract.interestRatePctMonthly),
      cancellationFeePct:
        contract.cancellationFeePct === null ? null : Number(contract.cancellationFeePct),
      discountIncludesDueDate: true,
      lateFeePct: null,
      correctionIndex: null,
    },
  };
}

/** Imported contracts may simply lack this record, so they still ask for a review. */
function absentMaterialTerms(
  contract: StudentContract,
  saleCount: number,
): Pick<DraftTerms, "materialInstallmentsCents" | "withoutMaterial"> | null {
  return contract.commandId && contract.plannedBooks.length === 0 && saleCount === 0
    ? { materialInstallmentsCents: [], withoutMaterial: true }
    : null;
}

function materialPayments({ material, installments }: Order): Payment[] | null {
  if (!material || material.chargedAmountCents === null) return null;
  if (material.chargedAmountCents === 0) return [];
  if (installments.some((line) => line.plannedExternalInstallments !== null))
    return plannedPayments(installments, material.chargedAmountCents);
  const recorded = installments.reduce((sum, line) => sum + line.amountCents, 0);
  // A book paid to the school prints its own charges; a card's are not on record one by one.
  if (
    recorded === material.chargedAmountCents &&
    installments.length >= material.quotedInstallments
  )
    return askedPayments(installments);
  const agreed = installments.filter((line) => isAgreed(line));
  if (agreed.length === installments.length)
    return undated(splitPayment(material.chargedAmountCents, material.quotedInstallments));
  const cashCents = agreed.reduce((sum, line) => sum + line.amountCents, 0);
  const cardFeePct = Number(material.cardFeePct ?? 0);
  if (cardFeePct === 0) return askedPayments(agreed);
  const { totalCents } = materialFinalPriceQuote({ cashCents, cardFeePct });
  return undated(splitPayment(totalCents, agreed.length));
}

const undated = (amounts: number[] | null): Payment[] | null =>
  amounts && amounts.map((cents) => ({ dueDate: null, cents }));

/** Every line has to add up to the sale before the canceled ones are left out. */
function plannedPayments(lines: DraftLine[], chargedCents: number): Payment[] | null {
  const amounts = lines.map((line) => ({
    line,
    payments: splitPayment(
      line.amountCents + (line.plannedCardFeeCents ?? 0),
      line.plannedExternalInstallments ?? 1,
    ),
  }));
  const total = amounts
    .flatMap(({ payments }) => payments ?? [])
    .reduce((sum, amount) => sum + amount, 0);
  if (amounts.some(({ payments }) => payments === null) || total !== chargedCents) return null;
  return amounts.flatMap(({ line, payments }) => {
    const cents = askedCents(line);
    if (cents === null) return [];
    // Paid at once it is due on its day; a card's installments are on the card's own days.
    return payments?.length === 1
      ? [
          {
            dueDate: toDateOnlyString(line.dueDate),
            cents: cents + (line.plannedCardFeeCents ?? 0),
          },
        ]
      : (undated(payments) ?? []);
  });
}

// Historic imports can have incomplete quotes. Keep the rest of finance readable.
const MAX_PAYMENT_COUNT = 120;
function splitPayment(total: number, count: number): number[] | null {
  if (count < 1 || count > MAX_PAYMENT_COUNT || total < count) return null;
  const plan = materialInstallmentPlan(total, count);
  return Array.from({ length: count }, (_value, index) =>
    index === count - 1 ? plan.lastInstallmentCents : plan.installmentCents,
  );
}
