import { Prisma as SQL } from "@lazuli/db/prisma";
import type { Prisma, TransactionClient } from "@lazuli/db";
import { saoPauloDateOnly } from "@lazuli/domain";
import type { StudentListInput } from "@lazuli/validators";
import {
  missingDocumentsWhere,
  placementCandidates,
  completedPlacement,
} from "../dashboard/home-pending.js";
import { healthPendingWhere } from "../dashboard/home-health.js";
import { occurrencePendingWhere } from "../dashboard/home-occurrences.js";
import { endedWhere } from "../dashboard/home-model.js";
import { pendingClassRecordCutoff } from "../class-records/pending-policy.js";
import { upcomingMaterial } from "../finance/internal/upcoming-material.js";
import { pendingRenewalWhere } from "../finance/internal/renewal-pending.js";
import { readOverdueContracts } from "../finance/internal/overdue-contracts.js";
import { pendingRegistrationWhere } from "./pending-actions.js";
import { adultCutoffDateOnly } from "./date-rules.js";

type Kind = NonNullable<StudentListInput["pending"]>[number];
type Filter = Prisma.StudentWhereInput;

export async function studentPendingFilter(
  database: TransactionClient,
  kinds: Kind[],
  now: Date,
): Promise<Filter> {
  const today = saoPauloDateOnly(now);
  const filters: Record<Kind, () => Filter | Promise<Filter>> = {
    class: () => pendingRegistrationWhere(now, ["class"]),
    contract: () => pendingRegistrationWhere(now, ["contract"]),
    documents: () => missingDocumentsWhere(new Date(adultCutoffDateOnly(now))),
    health: () => ({ healthPending: { is: healthPendingWhere(now) } }),
    occurrences: () => ({ pedagogicalOccurrences: { some: occurrencePendingWhere() } }),
    appointments: () => ({
      appointments: {
        some: {
          status: "SCHEDULED",
          deletedAt: null,
          ...endedWhere(pendingClassRecordCutoff(now)),
        },
      },
    }),
    allocation: () => ({
      admissionCandidates: {
        some: { status: "WAITING", deletedAt: null, allocationPendingAt: { not: null } },
      },
    }),
    placement: async () => {
      const candidates = await placementCandidates(database);
      return {
        admissionCandidates: {
          some: {
            id: {
              in: candidates
                .filter((row) => row.studentId && !completedPlacement(row))
                .map((row) => row.id),
            },
          },
        },
      };
    },
    semester: () => ({
      status: "ACTIVE",
      semesterPlacements: {
        some: {
          deletedAt: null,
          declinedAt: null,
          publishedAt: null,
          semester: { deletedAt: null, endDate: { gte: new Date(today) } },
        },
      },
    }),
    renewals: () => ({ contracts: { some: pendingRenewalWhere(today) } }),
    materials: async () => {
      const rows = await database.$queryRaw<{ id: string }[]>(SQL.sql`
        WITH params AS (SELECT ${today}::date AS today)
        SELECT s.id FROM "Student" s CROSS JOIN params
        CROSS JOIN LATERAL (${upcomingMaterial(SQL.sql`s.id`)}) book
        WHERE s.deleted_at IS NULL AND s.status='ACTIVE'
      `);
      return { id: { in: rows.map((row) => row.id) } };
    },
    overdue: async () => ({
      id: { in: (await readOverdueContracts(database, now)).map((row) => row.studentId) },
    }),
  };
  return { OR: await Promise.all([...new Set(kinds)].map((kind) => filters[kind]())) };
}
