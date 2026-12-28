import { readMaterialCoverage } from "@lazuli/db/material-purchases";
import type { Prisma } from "@lazuli/db";
import { accountOf, owedToday, type LedgerEnrollment } from "@lazuli/domain/student-ledger";
import {
  contractSelect,
  ordersOutlook,
  pastDueInstallmentIds,
  studentOf,
  toRow,
  type ContractListRow,
  type SelectedContract,
} from "./contracts-select.js";
import {
  enrollmentPage,
  type EnrollmentPage,
  type EnrollmentPageOptions,
} from "./enrollment-page.js";
import type { FinanceDatabase } from "./shared.js";
import { readStudentLedgers } from "./student-ledger.js";

/** The enrollment of a line, told as on the student page. */
export type ListedEnrollment = Pick<
  LedgerEnrollment,
  "id" | "start" | "end" | "endedOn" | "agreed" | "classes"
> & { semesters: string[] };
type Facts = { enrollment: ListedEnrollment; overdueTodayCents: number };

/** One enrollment of the list, with its contract or still without one. */
export type EnrollmentListRow = Pick<
  ContractListRow,
  | "id"
  | "student"
  | "startsOn"
  | "endsOn"
  | "installmentCount"
  | "uniformInstallmentAmountCents"
  | "paymentProgress"
  | "scholarshipPct"
  | "status"
  | "serviceStatus"
  | "materials"
  | "plannedBooks"
> & {
  /** Null for the one still waiting for its contract. */
  contractId: string | null;
  payer: ContractListRow["payer"] | null;
  /** Null when the student page lists none for this contract. */
  enrollment: ListedEnrollment | null;
  /** "Vencido hoje" of tuition, fee and books, as on the student page. */
  overdueTodayCents: number;
  renewalPending: boolean;
  /** Nobody chose yet the book of one of its semesters. */
  bookToSet: boolean;
  materialDue: string | null;
  materialOutlook: NonNullable<ContractListRow["materialOutlook"]>;
};

type Line = { id: string; studentId: string; orders: SelectedContract["orders"] };

/**
 * Asks the student page's own reading, once per student: which contract is of which enrollment, and
 * with which classes, is decided there and nowhere else.
 */
async function factsOf(
  database: FinanceDatabase,
  { lines, now }: { lines: readonly Line[]; now: Date },
): Promise<Map<string, Facts>> {
  const told = new Map<string, Facts>();
  const pastDue = new Map(
    lines.map(({ id, orders }) => [id, new Set(pastDueInstallmentIds({ orders }, now))] as const),
  );
  const studentIds = [...new Set(lines.map(({ studentId }) => studentId))];
  const chargeIds = [...pastDue.values()].flatMap((ids) => [...ids]);
  for (const ledger of await readStudentLedgers(database, { studentIds, chargeIds, now }))
    for (const row of ledger.enrollments) {
      const line = row.contractId ?? row.id;
      const late = pastDue.get(line);
      if (!late) continue;
      const { id, start, end, endedOn, agreed, classes } = row;
      told.set(line, {
        enrollment: {
          id,
          start,
          end,
          endedOn,
          agreed,
          classes,
          semesters: ledger.details.semesters[id] ?? [],
        },
        overdueTodayCents: ledger.charges
          .filter((charge) => late.has(charge.id))
          .reduce((sum, charge) => sum + owedToday(accountOf(ledger, charge), ledger.today), 0),
      });
    }
  return told;
}

/** Charged without a contract: all that one waiting for it has, or what came before it. */
const registrationSelect = {
  id: true,
  student: contractSelect.student,
  orders: {
    ...contractSelect.orders,
    where: { deletedAt: null, contractId: null },
    select: { ...contractSelect.orders.select, payer: { select: { id: true, name: true } } },
  },
} satisfies Prisma.RegistrationSelect;
type SelectedRegistration = Prisma.RegistrationGetPayload<{ select: typeof registrationSelect }>;

type RowStart = Omit<
  EnrollmentListRow,
  "renewalPending" | "bookToSet" | "materialDue" | "materialOutlook"
>;

/** Without a contract there is no agreed tuition; what was charged is told all the same. */
function waitingRow(
  { id, student, orders }: SelectedRegistration,
  { facts, now }: { facts: Facts; now: Date },
): RowStart {
  const { enrollment, overdueTodayCents } = facts;
  return {
    id,
    contractId: null,
    payer: orders.findLast(({ payer }) => payer)?.payer ?? null,
    student: studentOf(student, now),
    startsOn: enrollment.start,
    endsOn: enrollment.end,
    ...ordersOutlook({ orders, ended: enrollment.endedOn !== null }, now),
    scholarshipPct: 0,
    serviceStatus: enrollment.endedOn ? "ENDED" : "ACTIVE",
    plannedBooks: [],
    enrollment,
    overdueTodayCents,
  };
}

type Own = {
  contracts: Map<string, SelectedContract>;
  registrations: Map<string, SelectedRegistration>;
};

/** Each contract with what was charged before it arrived, and the ones still waiting for theirs. */
async function ownOf(database: FinanceDatabase, { lines }: EnrollmentPage): Promise<Own> {
  const idsOf = (kind: boolean): string[] =>
    lines.filter(({ contract }) => contract === kind).map(({ id }) => id);
  const contracts = await database.contract.findMany({
    where: { id: { in: idsOf(true) } },
    select: { ...contractSelect, registrationId: true },
  });
  const ids = [...idsOf(false), ...contracts.flatMap(({ registrationId }) => registrationId ?? [])];
  const read = await database.registration.findMany({
    where: { id: { in: ids } },
    select: registrationSelect,
  });
  const registrations = new Map(read.map((row) => [row.id, row]));
  const before = (id: string | null): SelectedContract["orders"] =>
    registrations.get(id ?? "")?.orders ?? [];
  return {
    registrations,
    contracts: new Map(
      contracts.map((row) => [
        row.id,
        { ...row, orders: [...row.orders, ...before(row.registrationId)] },
      ]),
    ),
  };
}

export async function listEnrollments(
  database: FinanceDatabase,
  options: EnrollmentPageOptions,
): Promise<{ rows: EnrollmentListRow[]; page: number; pageSize: number; total: number }> {
  const { now, page, pageSize } = options;
  const found = await enrollmentPage(database, options);
  const { contracts, registrations } = await ownOf(database, found);
  const own = found.lines.flatMap(({ id }) => contracts.get(id) ?? registrations.get(id) ?? []);
  const facts = await factsOf(database, {
    lines: own.map(({ id, student, orders }) => ({ id, studentId: student.id, orders })),
    now,
  });
  const coverage = await readMaterialCoverage(database, [
    ...new Set(own.map(({ student }) => student.id)),
  ]);
  const renewals = new Set(found.lines.filter(({ renewal }) => renewal).map(({ id }) => id));
  const toSet = new Set(found.lines.filter((line) => line.bookToSet).map(({ id }) => id));
  const row = (id: string): RowStart | null => {
    const told = facts.get(id);
    const contract = contracts.get(id);
    if (contract)
      return {
        ...toRow(contract, { now, coverage: coverage.get(contract.student.id) }),
        contractId: id,
        enrollment: told?.enrollment ?? null,
        overdueTodayCents: told?.overdueTodayCents ?? 0,
      };
    const waiting = registrations.get(id);
    // One the student page no longer lists is not an enrollment either.
    return waiting && told ? waitingRow(waiting, { facts: told, now }) : null;
  };
  const rows = found.lines.flatMap(({ id }): EnrollmentListRow[] => {
    const start = row(id);
    if (!start) return [];
    const books = found.materials.get(start.student.id) ?? [];
    return [
      {
        ...start,
        renewalPending: renewals.has(id),
        bookToSet: toSet.has(id),
        materialDue: books.find((book) => book.status === "ACQUIRE")?.name ?? null,
        materialOutlook: books,
      },
    ];
  });
  return { rows, page, pageSize, total: found.total };
}
