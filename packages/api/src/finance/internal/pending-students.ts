import { Prisma as SQL } from "@lazuli/db/prisma";
import { upcomingMaterial } from "./upcoming-material.js";
import { pendingRenewalWhere } from "./renewal-pending.js";
import { readOverdueContracts, withDebtToday } from "./overdue-contracts.js";
import type { TransactionClient, Prisma } from "@lazuli/db";
import { saoPauloDateOnly } from "@lazuli/domain";

export async function financialPendingStudentWhere(
  database: TransactionClient,
  { kind, now }: { kind: "materials" | "overdue" | "renewals"; now: Date },
): Promise<Prisma.StudentWhereInput> {
  const today = saoPauloDateOnly(now);
  if (kind === "renewals") return { contracts: { some: pendingRenewalWhere(today) } };
  if (kind === "overdue") {
    const rows = await readOverdueContracts(database, now);
    return { id: { in: rows.map((row) => row.studentId) } };
  }
  const rows = await database.$queryRaw<{ id: string }[]>(SQL.sql`
        WITH params AS (SELECT ${today}::date AS today)
        SELECT s.id FROM "Student" s CROSS JOIN params
        CROSS JOIN LATERAL (${upcomingMaterial(SQL.sql`s.id`)}) book
        WHERE s.deleted_at IS NULL AND s.status='ACTIVE'
      `);
  return { id: { in: rows.map((row) => row.id) } };
}

const MS_PER_DAY = 86_400_000;

export type FinancialPendingFacts = {
  materials: Map<string, { book: string }>;
  renewals: Map<string, { endsOn: string; daysLeft: number }>;
  overdue: Map<string, { balanceCents: number; maxOverdueDays: number; installmentCount: number }>;
};
type FinancialKind = keyof FinancialPendingFacts;

/**
 * The finance facts behind the students listing's pending columns, read only
 * for the students on the page and only for the selected kinds. Membership
 * matches `financialPendingStudentWhere`: a student without the pending has no entry.
 */
export async function financialPendingStudentFacts(
  database: TransactionClient,
  input: { kinds: readonly FinancialKind[]; studentIds: readonly string[]; now: Date },
): Promise<FinancialPendingFacts> {
  const wants = (kind: FinancialKind): boolean =>
    input.kinds.includes(kind) && input.studentIds.length > 0;
  const [materials, renewals, overdue] = await Promise.all([
    wants("materials") ? materialFacts(database, input) : new Map(),
    wants("renewals") ? renewalFacts(database, input) : new Map(),
    wants("overdue") ? overdueFacts(database, input) : new Map(),
  ]);
  return { materials, renewals, overdue };
}

type FactsInput = { studentIds: readonly string[]; now: Date };

async function materialFacts(
  database: TransactionClient,
  { studentIds, now }: FactsInput,
): Promise<FinancialPendingFacts["materials"]> {
  const rows = await database.$queryRaw<{ id: string; book: string }[]>(SQL.sql`
        WITH params AS (SELECT ${saoPauloDateOnly(now)}::date AS today)
        SELECT s.id, book.name AS book FROM "Student" s CROSS JOIN params
        CROSS JOIN LATERAL (${upcomingMaterial(SQL.sql`s.id`)}) book
        WHERE s.deleted_at IS NULL AND s.status='ACTIVE' AND s.id = ANY(${[...studentIds]}::uuid[])
      `);
  return new Map(rows.map((row) => [row.id, { book: row.book }]));
}

async function renewalFacts(
  database: TransactionClient,
  { studentIds, now }: FactsInput,
): Promise<FinancialPendingFacts["renewals"]> {
  const today = saoPauloDateOnly(now);
  const rows = await database.contract.findMany({
    where: { ...pendingRenewalWhere(today), studentId: { in: [...studentIds] } },
    orderBy: [{ endsOn: "asc" }, { id: "asc" }],
    select: { studentId: true, endsOn: true },
  });
  const facts: FinancialPendingFacts["renewals"] = new Map();
  for (const row of rows) {
    if (row.endsOn === null || facts.has(row.studentId)) continue;
    const endsOn = row.endsOn.toISOString().slice(0, today.length);
    const daysLeft = Math.round((row.endsOn.getTime() - new Date(today).getTime()) / MS_PER_DAY);
    facts.set(row.studentId, { endsOn, daysLeft });
  }
  return facts;
}

async function overdueFacts(
  database: TransactionClient,
  { studentIds, now }: FactsInput,
): Promise<FinancialPendingFacts["overdue"]> {
  const overdue = await readOverdueContracts(database, { now, studentIds });
  const rows = await withDebtToday(database, { rows: overdue, now });
  const facts: FinancialPendingFacts["overdue"] = new Map();
  for (const row of rows) {
    const current = facts.get(row.studentId);
    facts.set(row.studentId, {
      balanceCents: (current?.balanceCents ?? 0) + row.owedTodayCents,
      maxOverdueDays: Math.max(current?.maxOverdueDays ?? 0, row.overdueDays),
      installmentCount: (current?.installmentCount ?? 0) + row.installmentCount,
    });
  }
  return facts;
}
