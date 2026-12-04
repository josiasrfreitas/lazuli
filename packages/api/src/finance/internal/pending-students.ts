import { Prisma as SQL } from "@lazuli/db/prisma";
import { upcomingMaterial } from "./upcoming-material.js";
import { pendingRenewalWhere } from "./renewal-pending.js";
import { readOverdueContracts } from "./overdue-contracts.js";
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
