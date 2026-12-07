import { financialPendingStudentWhere } from "../finance/index.js";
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
import { pendingRegistrationWhere } from "./pending-actions.js";
import { adultCutoffDateOnly } from "./date-rules.js";

type Kind = NonNullable<StudentListInput["pending"]>[number];
type Filter = Prisma.StudentWhereInput;

export async function studentPendingFilter(
  database: TransactionClient,
  { kinds, now, match = "any" }: { kinds: Kind[]; now: Date; match?: "any" | "all" | undefined },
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
    semester: () => openPlacementWhere(today, { withPlan: true }),
    nextClass: () => openPlacementWhere(today, { withPlan: false }),
    renewals: () => financialPendingStudentWhere(database, { kind: "renewals", now }),
    materials: () => financialPendingStudentWhere(database, { kind: "materials", now }),
    overdue: () => financialPendingStudentWhere(database, { kind: "overdue", now }),
  };
  const conditions = await Promise.all(
    [...new Set(kinds)].map((kind) => Promise.resolve(filters[kind]())),
  );
  // "all" narrows to students that have every selected pending; "any" keeps the union.
  return match === "all" ? { AND: conditions } : { OR: conditions };
}

/** Same membership as the home `semester` / `nextClass` queues: unpublished, Period not ended. */
export function openPlacementWhere(today: string, { withPlan }: { withPlan: boolean }): Filter {
  return {
    status: { in: ["ACTIVE", "INTAKE"] },
    semesterPlacements: { some: openPlacementRowWhere(today, { withPlan }) },
  };
}

export function openPlacementRowWhere(
  today: string,
  { withPlan }: { withPlan: boolean },
): Prisma.SemesterPlacementWhereInput {
  return {
    deletedAt: null,
    declinedAt: null,
    publishedAt: null,
    planId: withPlan ? { not: null } : null,
    semester: { deletedAt: null, endDate: { gte: new Date(today) } },
  };
}
