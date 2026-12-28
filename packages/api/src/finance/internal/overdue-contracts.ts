import { sql } from "kysely";
import { saoPauloDateOnly } from "@lazuli/domain";
import type { FinanceDatabase } from "./shared.js";
import { pastDueInstallmentIds, type SelectedContract } from "./contracts-select.js";
import { owedTodayByCharge } from "./installments-owed.js";
import { ledgerQuery } from "./installments-query.js";

const STUDENT_NAME_COLUMN = "student.full_name";
const CONTRACT_ID_COLUMN = "contract.id";
const STUDENT_ID_COLUMN = "student.id";
export type OverdueContract = {
  /** Null for what the student owes outside any contract, such as a loose charge. */
  contractId: string | null;
  studentId: string;
  studentName: string;
  installmentCount: number;
  /** On the books, without the charges the terms add: only for totals of the school. */
  balanceCents: number;
  overdueDays: number;
  installmentIds: string[];
};
export type OverdueContractToday = Omit<OverdueContract, "installmentIds"> & {
  owedTodayCents: number;
};

/**
 * One actionable debt per contract, regardless of who pays for other students, and one per student
 * for what belongs to no contract.
 * Listings pass `studentIds` to read only the students on their current page.
 */
export function readOverdueContracts(
  database: FinanceDatabase,
  scope: Date | { now: Date; studentIds: readonly string[] },
): Promise<OverdueContract[]> {
  const { now, studentIds } = scope instanceof Date ? { now: scope, studentIds: null } : scope;
  return ledgerQuery({
    kysely: database.$kysely,
    businessDate: saoPauloDateOnly(now),
    search: undefined,
  })
    .selectFrom("ledger")
    .innerJoin("Order as source", "source.id", "ledger.orderId")
    .leftJoin("Contract as contract", CONTRACT_ID_COLUMN, "source.contract_id")
    .leftJoin("OrderBeneficiary as beneficiary", (join) =>
      join
        .onRef("beneficiary.order_id", "=", "source.id")
        .on("source.contract_id", "is", null)
        .on("beneficiary.deleted_at", "is", null),
    )
    .innerJoin("Student as student", (join) =>
      join.on(STUDENT_ID_COLUMN, "=", sql`coalesce(contract.student_id, beneficiary.student_id)`),
    )
    .where("ledger.status", "=", "OVERDUE")
    .where("contract.deleted_at", "is", null)
    .where("student.deleted_at", "is", null)
    .$if(studentIds !== null, (query) =>
      query.where(STUDENT_ID_COLUMN, "in", [...(studentIds ?? [])]),
    )
    .select([
      `${CONTRACT_ID_COLUMN} as contractId`,
      "student.id as studentId",
      `${STUDENT_NAME_COLUMN} as studentName`,
      sql<number>`count(*)::integer`.as("installmentCount"),
      sql<number>`sum("ledger"."collectibleBalanceCents")::double precision`.as("balanceCents"),
      sql<number>`max("ledger"."overdueDays")::integer`.as("overdueDays"),
      sql<string[]>`array_agg("ledger"."installmentId")`.as("installmentIds"),
    ])
    .groupBy([CONTRACT_ID_COLUMN, STUDENT_ID_COLUMN, STUDENT_NAME_COLUMN])
    .orderBy("overdueDays", "desc")
    .orderBy(STUDENT_NAME_COLUMN, "asc")
    .orderBy(CONTRACT_ID_COLUMN, "asc")
    .execute();
}

/** What each of these debts is worth today, as on the student page. */
export async function withDebtToday(
  database: FinanceDatabase,
  { rows, now }: { rows: readonly OverdueContract[]; now: Date },
): Promise<OverdueContractToday[]> {
  const owed = await owedTodayByCharge(database, {
    overdue: rows.flatMap(({ installmentIds, studentId }) =>
      installmentIds.map((id) => ({ id, studentId, bookedCents: 0 })),
    ),
    now,
  });
  return rows.map(({ installmentIds, ...row }) => ({
    ...row,
    owedTodayCents: installmentIds.reduce((sum, id) => sum + (owed.get(id) ?? 0), 0),
  }));
}

export async function overdueTodayByContract(
  database: FinanceDatabase,
  { contracts, now }: { contracts: readonly SelectedContract[]; now: Date },
): Promise<Map<string, number>> {
  const late = contracts.map((row) => ({ row, ids: pastDueInstallmentIds(row, now) }));
  const owed = await owedTodayByCharge(database, {
    overdue: late.flatMap(({ row, ids }) =>
      ids.map((id) => ({ id, studentId: row.student.id, bookedCents: 0 })),
    ),
    now,
  });
  return new Map(
    late.map(({ row, ids }) => [row.id, ids.reduce((sum, id) => sum + (owed.get(id) ?? 0), 0)]),
  );
}
