import { Prisma } from "@lazuli/db/prisma";
import { saoPauloDateOnly } from "@lazuli/domain";
import { pendingRenewalWhere } from "./renewal-pending.js";
import type { FinanceDatabase } from "./shared.js";
import { upcomingMaterial } from "./upcoming-material.js";

/** One page of a school-wide queue; the total always counts the whole queue. */
type QueuePage = { now: Date; skip: number; take: number };

export interface PendingQueues {
  renewalQueue: (page: QueuePage) => ReturnType<typeof readRenewalQueue>;
  materialQueue: (page: QueuePage) => ReturnType<typeof readMaterialQueue>;
}

export function pendingQueues(database: FinanceDatabase): PendingQueues {
  return {
    renewalQueue: (page) => readRenewalQueue(database, page),
    materialQueue: (page) => readMaterialQueue(database, page),
  };
}

/** Contracts to renew, the first to end on top. */
async function readRenewalQueue(
  database: FinanceDatabase,
  { now, skip, take }: QueuePage,
): Promise<{
  total: number;
  rows: { contractId: string; studentId: string; studentName: string; endsOn: Date | null }[];
}> {
  const where = pendingRenewalWhere(saoPauloDateOnly(now));
  const [total, rows] = await Promise.all([
    database.contract.count({ where }),
    database.contract.findMany({
      where,
      skip,
      take,
      orderBy: [{ endsOn: "asc" }, { id: "asc" }],
      select: { id: true, studentId: true, endsOn: true, student: { select: { fullName: true } } },
    }),
  ]);
  return {
    total,
    rows: rows.map(({ id, studentId, endsOn, student }) => ({
      contractId: id,
      studentId,
      studentName: student.fullName,
      endsOn,
    })),
  };
}

/** Active students with a book to buy now, by name. */
async function readMaterialQueue(
  database: FinanceDatabase,
  { now, skip, take }: QueuePage,
): Promise<{ total: number; rows: { studentId: string; studentName: string; book: string }[] }> {
  const rows = await database.$queryRaw<
    Array<{ id: string | null; name: string; book: string; total: bigint }>
  >(Prisma.sql`
    WITH params AS (SELECT ${saoPauloDateOnly(now)}::date AS today), needs AS (
      SELECT s.id,s.full_name AS name,book.name AS book FROM "Student" s CROSS JOIN params
      CROSS JOIN LATERAL (${upcomingMaterial(Prisma.sql`s.id`)}) book WHERE s.deleted_at IS NULL AND s.status='ACTIVE'
    ) SELECT page.*, totals.total FROM (SELECT count(*) AS total FROM needs) totals LEFT JOIN LATERAL
      (SELECT * FROM needs ORDER BY name,id LIMIT ${take} OFFSET ${skip}) page ON true ORDER BY page.name,page.id
  `);
  return {
    total: Number(rows[0]?.total ?? 0),
    // Past the last page, one row still brings the total, without a student.
    rows: rows.flatMap(({ id, name, book }) =>
      id ? [{ studentId: id, studentName: name, book }] : [],
    ),
  };
}
