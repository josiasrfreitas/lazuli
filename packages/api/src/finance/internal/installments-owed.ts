import { accountOf, owedToday } from "@lazuli/domain/student-ledger";
import type { FinanceInstallmentRow, FinanceInstallmentsOutput } from "@lazuli/validators";
import type { FinanceDatabase } from "./shared.js";
import { readStudentLedgers } from "./student-ledger.js";

type Row = FinanceInstallmentRow;
type OverdueCharge = { id: string; studentId: string | null; bookedCents: number };

/**
 * What each overdue charge is worth today, asked of the same function as the student page. A charge
 * of nobody has no terms to add, so its booked balance stands.
 */
export async function owedTodayByCharge(
  database: FinanceDatabase,
  { overdue, now }: { overdue: readonly OverdueCharge[]; now: Date },
): Promise<Map<string, number>> {
  const owed = new Map(overdue.map((row) => [row.id, row.bookedCents]));
  const studentIds = new Set(overdue.flatMap(({ studentId }) => (studentId ? [studentId] : [])));
  if (studentIds.size === 0) return owed;
  const chargeIds = [...owed.keys()];
  const ledgers = await readStudentLedgers(database, {
    studentIds: [...studentIds],
    chargeIds,
    now,
  });
  for (const ledger of ledgers)
    for (const charge of ledger.charges)
      if (owed.has(charge.id))
        owed.set(charge.id, owedToday(accountOf(ledger, charge), ledger.today));
  return owed;
}

const overdueCharges = (rows: readonly Row[]): OverdueCharge[] =>
  rows
    .filter(({ status }) => status === "OVERDUE")
    .map((row) => ({
      id: row.installmentId,
      studentId: row.beneficiaries[0]?.studentId ?? null,
      bookedCents: row.collectibleBalanceCents,
    }));

/** Only one page gets here: filters, order and totals of the school stay on the booked balance. */
export async function withOwedToday(
  database: FinanceDatabase,
  { list, now }: { list: FinanceInstallmentsOutput; now: Date },
): Promise<FinanceInstallmentsOutput> {
  const rows = "groups" in list ? list.groups.flatMap((group): Row[] => group.rows) : list.rows;
  const owed = await owedTodayByCharge(database, { overdue: overdueCharges(rows), now });
  const told = <T extends Row>(row: T): T => {
    const owedTodayCents = owed.get(row.installmentId);
    return owedTodayCents === undefined ? row : { ...row, owedTodayCents };
  };
  const grouped = <T extends { rows: Row[] }>(group: T): T & { owedTodayCents: number } => ({
    ...group,
    rows: group.rows.map((row) => told(row)),
    owedTodayCents: group.rows.reduce(
      (sum, row) => sum + (owed.get(row.installmentId) ?? row.collectibleBalanceCents),
      0,
    ),
  });
  if (list.view === "overdue")
    return { ...list, groups: list.groups.map((group) => grouped(group)) };
  if (list.view === "grouped")
    return { ...list, groups: list.groups.map((group) => grouped(group)) };
  return { ...list, rows: list.rows.map((row) => told(row)) };
}
