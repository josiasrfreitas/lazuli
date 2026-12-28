import {
  draftTerms,
  studentContractSelect,
  type DraftLine,
  type DraftTerms,
  type StudentContract,
} from "./contract-draft-terms.js";
import { paidMaterialHistory } from "./student-materials.js";
import { studentPaymentWhere } from "./student-payments-query.js";
import { pendingRenewalWhere } from "./renewal-pending.js";
import { readMaterialNeeds } from "./material-needs.js";
import { isMinorInSaoPaulo } from "../../students/date-rules.js";
import {
  contractPayerRole,
  saoPauloDateOnly,
  type ContractSigner,
  type StudentFinanceSummary,
} from "@lazuli/domain";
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

function renegotiatedAdjustment({ adjustments }: Pick<DraftLine, "adjustments">): number {
  return adjustments
    .filter(({ role }) => role !== "FIXED_DISCOUNT")
    .reduce((sum, { amountCents }) => sum + amountCents, 0);
}

/** The amount of every installment, when they are all the same. */
function uniformAmount({ installments }: StudentContract["orders"][number]): number | null {
  const [first, ...others] = installments.map(
    (row) => row.amountCents + renegotiatedAdjustment(row),
  );
  return first !== undefined && others.every((cents) => cents === first) ? first : null;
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
    uniformAmountCents: uniformAmount(order),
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
