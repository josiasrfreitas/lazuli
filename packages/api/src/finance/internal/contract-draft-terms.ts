import { purchasedBooks } from "@lazuli/db/material-purchases";
import type { Prisma } from "@lazuli/db";
import {
  materialFinalPriceQuote,
  materialInstallmentPlan,
  priceAfterDiscountCents,
  type StudentContractPreviewInput,
} from "@lazuli/domain";
import { classNow } from "@lazuli/domain/student-ledger";
import { draftBookTerms } from "../draft-book-terms.js";
import { remainingAllocationCents } from "./payment-net.js";
import { toDateOnlyString } from "./shared.js";
import type { paidMaterialHistory } from "./student-materials.js";

const classStay = {
  entryDate: true,
  exitDate: true,
  class: { select: { portalClassName: true } },
} satisfies Prisma.EnrollmentSelect;
export const studentContractSelect = {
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
  pricedByTotal: true,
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
export type StudentContract = Prisma.ContractGetPayload<{ select: typeof studentContractSelect }>;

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

export type DraftTerms = Omit<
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
export type DraftLine = StudentContract["orders"][number]["installments"][number];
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

/** Every charged installment, only for a contract agreed by its total. */
const scheduleOf = (
  { pricedByTotal }: StudentContract,
  tuition: NonNullable<DraftTerms["tuitionSchedule"]>,
): Pick<DraftTerms, "tuitionSchedule"> | null =>
  pricedByTotal && tuition.length > 0 ? { tuitionSchedule: tuition } : null;

export function draftTerms(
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
    ...scheduleOf(contract, tuition),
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
