import {
  bookToSet,
  enrollmentMaterialOutlook,
  needsBook,
  type MaterialOutlook,
} from "./upcoming-material.js";
import { Prisma } from "@lazuli/db/prisma";
import { normalizeSearch, saoPauloDateOnly } from "@lazuli/domain";
import { searchMatchSql } from "../../search.js";
import {
  candidateConditions,
  FINANCIAL_STATUS,
  hasSchedule,
  statusFacts,
  type ContractStatusPageOptions,
} from "./contract-status-page.js";
import type { FinanceDatabase } from "./shared.js";

export const ENROLLMENT_STUDENTS_PER_PAGE = 25;

export type EnrollmentPageOptions = ContractStatusPageOptions & {
  followUp?: boolean | undefined;
  /** Only the enrollments still open that wait for this. */
  missing?: "CONTRACT" | "CLASS" | "RENEWAL" | undefined;
  /** Students in each page. */
  pageSize: number;
};
export type EnrollmentPage = {
  total: number;
  /** In the order of the list; `contract` tells the two kinds of id apart. */
  lines: { id: string; contract: boolean; renewal: boolean; bookToSet: boolean }[];
  materials: Map<string, MaterialOutlook[]>;
};

const NO_CLASS = Prisma.sql`NOT EXISTS (
  SELECT 1 FROM registration_enrollments link
  JOIN "Enrollment" stay ON stay.id = link.enrollment_id AND stay.deleted_at IS NULL
  JOIN "Class" room ON room.id = stay.class_id AND room.deleted_at IS NULL
  WHERE link.registration_id = r.id
)`;

/** Until its registration is saved, a contract has the classes of its own dates. */
const NONE_UNLINKED = Prisma.sql`NOT (c.registration_id IS NULL AND EXISTS (
  SELECT 1 FROM "Enrollment" stay JOIN "Class" room ON room.id = stay.class_id AND room.deleted_at IS NULL
  WHERE stay.student_id = c.student_id AND stay.deleted_at IS NULL
    AND stay.entry_date <= c.ends_on AND (stay.exit_date IS NULL OR stay.exit_date > c.starts_on)
))`;

/** It ends within 60 days, the student stays, and no other contract follows it. */
const TO_RENEW = Prisma.sql`(c.terminated_at IS NULL AND s.status = 'ACTIVE'
  AND c.ends_on BETWEEN params.today AND params.today + 60
  AND NOT EXISTS (SELECT 1 FROM "Contract" next WHERE next.renewed_from_id = c.id
    AND next.deleted_at IS NULL AND next.terminated_at IS NULL))`;

function contractConditions(options: EnrollmentPageOptions): Prisma.Sql {
  const conditions = [candidateConditions(options)];
  if (options.missing === "CONTRACT") conditions.push(Prisma.sql`false`);
  if (options.missing === "RENEWAL") conditions.push(TO_RENEW);
  if (options.missing === "CLASS")
    conditions.push(Prisma.sql`c.terminated_at IS NULL AND ${NO_CLASS} AND ${NONE_UNLINKED}`);
  return Prisma.join(conditions, " AND ");
}

const paidBy = (condition: Prisma.Sql): Prisma.Sql => Prisma.sql`EXISTS (
  SELECT 1 FROM "Order" o JOIN "Payer" p ON p.id = o.payer_id
  WHERE o.registration_id = r.id AND o.contract_id IS NULL AND o.deleted_at IS NULL AND ${condition}
)`;

function waitingMatches({
  query: typed,
  payerId,
  materialState,
}: EnrollmentPageOptions): Prisma.Sql[] {
  const query = normalizeSearch(typed ?? "");
  return [
    ...(payerId ? [paidBy(Prisma.sql`p.id = ${payerId}::uuid`)] : []),
    ...(materialState === "ACQUIRED"
      ? [
          paidBy(Prisma.sql`o.cancelled_at IS NULL AND EXISTS (
            SELECT 1 FROM "MaterialOrder" m WHERE m.order_id = o.id)`),
        ]
      : []),
    ...(materialState === "PLANNED" ? [needsBook(Prisma.sql`r.student_id`)] : []),
    // Only a contract plans its books.
    ...(materialState === "TO_SET" ? [Prisma.sql`false`] : []),
    ...(query
      ? [
          Prisma.sql`(${searchMatchSql(Prisma.sql`s.full_name`, query)}
            OR ${paidBy(searchMatchSql(Prisma.sql`p.name`, query))})`,
        ]
      : []),
  ];
}

/** The same filters over an enrollment with no contract, paid by whoever its own charges say. */
function waitingConditions(options: EnrollmentPageOptions): Prisma.Sql {
  const { missing, studentId, startsFrom, endsTo, scheduleType } = options;
  const conditions = [
    Prisma.sql`r.deleted_at IS NULL`,
    Prisma.sql`NOT EXISTS (SELECT 1 FROM "Contract" c WHERE c.registration_id = r.id AND c.deleted_at IS NULL)`,
    ...waitingMatches(options),
  ];
  if (missing) conditions.push(Prisma.sql`r.ended_on IS NULL`);
  if (missing === "CLASS") conditions.push(NO_CLASS);
  if (missing === "RENEWAL") conditions.push(Prisma.sql`false`);
  if (studentId) conditions.push(Prisma.sql`r.student_id = ${studentId}::uuid`);
  if (startsFrom) conditions.push(Prisma.sql`r.ends_on >= ${startsFrom}::date`);
  if (endsTo) conditions.push(Prisma.sql`r.starts_on <= ${endsTo}::date`);
  if (scheduleType) conditions.push(hasSchedule(Prisma.sql`r.student_id`, scheduleType));
  return Prisma.join(conditions, " AND ");
}

/** What was charged before the contract arrived is of the same enrollment, as on its page. */
const OWN_ORDERS = Prisma.sql`(
  o.contract_id = filtered.contract_id
  OR (o.contract_id IS NULL AND o.registration_id = filtered.registration_id)
)`;

/**
 * Pages students before reading their enrollments, so each group is whole. An enrollment is a
 * contract, or a registration that has none; every write keeps the registrations up to date.
 */
export async function enrollmentPage(
  database: FinanceDatabase,
  options: EnrollmentPageOptions,
): Promise<EnrollmentPage> {
  const { pageSize, page } = options;
  const today = saoPauloDateOnly(options.now);
  const rows = await database.$queryRaw<
    Array<{
      id: string | null;
      student_id: string;
      contract: boolean;
      renewal: boolean;
      book_to_set: boolean;
      materials: MaterialOutlook[] | null;
      total: bigint;
    }>
  >(Prisma.sql`
    WITH params AS (SELECT ${today}::date AS today),
    filtered AS (
      SELECT c.id, c.id AS contract_id, c.registration_id, c.student_id, c.ends_on, c.terminated_at IS NOT NULL AS ended,
        ${TO_RENEW} AS renewal, ${bookToSet()} AS book_to_set
      FROM "Contract" c JOIN "Student" s ON s.id=c.student_id JOIN "Payer" p ON p.id=c.payer_id
      LEFT JOIN registrations r ON r.id=c.registration_id CROSS JOIN params
      WHERE ${contractConditions(options)} AND s.deleted_at IS NULL
      UNION ALL
      SELECT r.id, NULL, r.id, r.student_id, r.ends_on, r.ended_on IS NOT NULL, false, false
      FROM registrations r JOIN "Student" s ON s.id=r.student_id
      WHERE ${waitingConditions(options)} AND s.deleted_at IS NULL
    ), matches AS (
      SELECT filtered.* FROM filtered CROSS JOIN params
      ${options.status ? Prisma.sql`${statusFacts(OWN_ORDERS)} WHERE ${FINANCIAL_STATUS} = ${options.status}` : Prisma.empty}
    ), candidates AS (
      SELECT student_id, bool_or(renewal) AS renewal, min(ends_on) FILTER (WHERE ends_on >= params.today) AS next_end FROM matches CROSS JOIN params GROUP BY student_id
    ), students AS (
      SELECT candidates.*, need.materials, need.actionable FROM candidates CROSS JOIN params
      LEFT JOIN LATERAL (
        SELECT jsonb_agg(jsonb_build_object('enrollmentId', book.id, 'status', book.status, 'stageId', book.stage_id, 'name', book.name, 'code', book.code)
                 ORDER BY book.ends_on NULLS LAST, book.id) AS materials,
               bool_or(book.status = 'ACQUIRE') AS actionable
        FROM (${enrollmentMaterialOutlook(Prisma.sql`candidates.student_id`)}) book
      ) need ON true
    ), eligible AS (SELECT * FROM students ${options.followUp ? Prisma.sql`WHERE renewal OR actionable` : Prisma.empty}),
    page AS (SELECT * FROM eligible ORDER BY next_end NULLS LAST,student_id LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize})
    SELECT totals.total, m.id, m.contract_id IS NOT NULL AS contract, m.student_id, m.renewal, m.book_to_set, page.materials
    FROM (SELECT count(*) AS total FROM eligible) totals
    LEFT JOIN page ON true LEFT JOIN matches m ON m.student_id=page.student_id ORDER BY page.next_end NULLS LAST,page.student_id,m.ends_on DESC,m.id
  `);
  return {
    total: Number(rows[0]?.total ?? 0),
    lines: rows.flatMap(({ id, contract, renewal, book_to_set }) =>
      id ? [{ id, contract, renewal, bookToSet: book_to_set }] : [],
    ),
    materials: new Map(rows.map((row) => [row.student_id, row.materials ?? []])),
  };
}
