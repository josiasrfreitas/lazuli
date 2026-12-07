import { financialPendingStudentFacts } from "../finance/index.js";
import type { TransactionClient } from "@lazuli/db";
import { HEALTH_RECOVERY_MS, missingRegistrationDocuments, saoPauloDateOnly } from "@lazuli/domain";
import type { StudentPendingFacts, StudentPendingKind } from "@lazuli/validators";
import {
  missingDocumentsWhere,
  placementCandidates,
  placementStep,
} from "../dashboard/home-pending.js";
import { healthPendingWhere } from "../dashboard/home-health.js";
import { occurrencePendingWhere } from "../dashboard/home-occurrences.js";
import { dateOnly, endedWhere } from "../dashboard/home-model.js";
import { pendingClassRecordCutoff } from "../class-records/pending-policy.js";
import { pendingRegistrationWhere } from "./pending-actions.js";
import { openPlacementRowWhere } from "./list-pending.js";
import { adultCutoffDateOnly } from "./date-rules.js";

/**
 * Per-student facts for the pending columns of `students.list`. Each reader is
 * one batched query scoped to the page's student ids and applies the same
 * membership rule as `studentPendingFilter`, so a fact exists only when the
 * student really has that pending (the "Pendências" column relies on this).
 */

type Database = TransactionClient;
type Scope = { ids: string[]; now: Date; today: string };
type Facts<K extends StudentPendingKind> = Map<string, NonNullable<StudentPendingFacts[K]>>;
type Reader<K extends StudentPendingKind> = (database: Database, scope: Scope) => Promise<Facts<K>>;

const MS_PER_DAY = 86_400_000;
const FINANCIAL_KINDS = ["materials", "renewals", "overdue"] as const;

function daysBetween(from: string, to: string): number {
  return Math.round((new Date(to).getTime() - new Date(from).getTime()) / MS_PER_DAY);
}

// Both kinds share the waiting fact shape.
function registrationReader(kind: "class" | "contract"): Reader<"class"> & Reader<"contract"> {
  return async (database, { ids, now, today }) => {
    const rows = await database.student.findMany({
      where: { ...pendingRegistrationWhere(now, [kind]), id: { in: ids } },
      select: { id: true, createdAt: true },
    });
    return new Map(
      rows.map((row) => {
        const registeredOn = saoPauloDateOnly(row.createdAt);
        return [row.id, { registeredOn, waitingDays: daysBetween(registeredOn, today) }];
      }),
    );
  };
}

const readDocuments: Reader<"documents"> = async (database, { ids, now }) => {
  const adultCutoff = new Date(adultCutoffDateOnly(now));
  const rows = await database.student.findMany({
    where: { ...missingDocumentsWhere(adultCutoff), id: { in: ids } },
    select: {
      id: true,
      birthDate: true,
      documentSessions: {
        select: { files: { where: { deletedAt: null }, select: { kind: true } } },
      },
    },
  });
  return new Map(
    rows.map((row) => {
      const present = new Set(
        row.documentSessions.flatMap((session) => session.files.map((file) => file.kind)),
      );
      const minor = Boolean(row.birthDate && row.birthDate > adultCutoff);
      return [row.id, { missing: missingRegistrationDocuments(minor, present) }];
    }),
  );
};

const readHealth: Reader<"health"> = async (database, { ids, now }) => {
  const rows = await database.studentHealthPending.findMany({
    where: { ...healthPendingWhere(now), studentId: { in: ids } },
    select: { studentId: true, score: true, openedAt: true, recoveredAt: true },
  });
  return new Map(
    rows.map((row) => [
      row.studentId,
      {
        score: row.score ?? 0,
        observing: row.recoveredAt !== null,
        openedOn: row.openedAt ? saoPauloDateOnly(row.openedAt) : null,
        observeUntil: row.recoveredAt
          ? saoPauloDateOnly(new Date(row.recoveredAt.getTime() + HEALTH_RECOVERY_MS))
          : null,
      },
    ]),
  );
};

const readOccurrences: Reader<"occurrences"> = async (database, { ids, today }) => {
  const rows = await database.pedagogicalOccurrence.findMany({
    where: { ...occurrencePendingWhere(), studentId: { in: ids } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { studentId: true, status: true, createdAt: true },
  });
  const facts: Facts<"occurrences"> = new Map();
  for (const row of rows) {
    const open = row.status === "OPEN" ? 1 : 0;
    const current = facts.get(row.studentId);
    if (current) {
      facts.set(row.studentId, {
        ...current,
        count: current.count + 1,
        openCount: current.openCount + open,
      });
      continue;
    }
    const oldestOn = saoPauloDateOnly(row.createdAt);
    facts.set(row.studentId, {
      count: 1,
      openCount: open,
      oldestOn,
      oldestDays: daysBetween(oldestOn, today),
      oldestOpen: open === 1,
    });
  }
  return facts;
};

const readAppointments: Reader<"appointments"> = async (database, { ids, now, today }) => {
  const rows = await database.pedagogicalAppointment.findMany({
    where: {
      studentId: { in: ids },
      status: "SCHEDULED",
      deletedAt: null,
      ...endedWhere(pendingClassRecordCutoff(now)),
    },
    orderBy: [{ date: "asc" }, { id: "asc" }],
    select: { studentId: true, date: true },
  });
  const facts: Facts<"appointments"> = new Map();
  for (const row of rows) {
    const current = facts.get(row.studentId);
    const oldestOn = current?.oldestOn ?? dateOnly(row.date);
    facts.set(row.studentId, {
      count: (current?.count ?? 0) + 1,
      oldestOn,
      oldestDays: daysBetween(oldestOn, today),
    });
  }
  return facts;
};

const readSemester: Reader<"semester"> = async (database, { ids, today }) => {
  const rows = await database.semesterPlacement.findMany({
    where: {
      ...openPlacementRowWhere(today, { withPlan: true }),
      studentId: { in: ids },
      student: { status: { in: ["ACTIVE", "INTAKE"] } },
    },
    select: {
      studentId: true,
      effectiveDate: true,
      semester: { select: { name: true, startDate: true } },
      plan: { select: { name: true } },
    },
  });
  const facts: Facts<"semester"> = new Map();
  for (const row of rows) {
    const entryOn = dateOnly(row.effectiveDate ?? row.semester.startDate);
    const current = facts.get(row.studentId);
    if (current && current.entryOn <= entryOn) continue;
    facts.set(row.studentId, {
      semesterName: row.semester.name,
      planName: row.plan?.name ?? null,
      entryOn,
      daysUntil: daysBetween(today, entryOn),
    });
  }
  return facts;
};

/** One fact per student: the earliest target Period, then the oldest placement. */
const readNextClass: Reader<"nextClass"> = async (database, { ids, today }) => {
  const rows = await database.semesterPlacement.findMany({
    where: {
      ...openPlacementRowWhere(today, { withPlan: false }),
      studentId: { in: ids },
      student: { status: { in: ["ACTIVE", "INTAKE"] } },
    },
    orderBy: [{ semester: { startDate: "asc" } }, { createdAt: "asc" }, { id: "asc" }],
    select: {
      studentId: true,
      mode: true,
      createdAt: true,
      semester: { select: { name: true, startDate: true } },
      stage: { select: { name: true } },
    },
  });
  const facts: Facts<"nextClass"> = new Map();
  for (const row of rows) {
    if (facts.has(row.studentId)) continue;
    const recordedOn = saoPauloDateOnly(row.createdAt);
    facts.set(row.studentId, {
      semesterName: row.semester.name,
      semesterStartOn: dateOnly(row.semester.startDate),
      mode: row.mode,
      stageName: row.stage?.name ?? null,
      recordedOn,
      waitingDays: daysBetween(recordedOn, today),
    });
  }
  return facts;
};

const readPlacement: Reader<"placement"> = async (database, { ids }) => {
  const candidates = await placementCandidates(database, { studentIds: ids });
  const facts: Facts<"placement"> = new Map();
  for (const candidate of candidates) {
    const step = placementStep(candidate);
    if (candidate.studentId && step && !facts.has(candidate.studentId)) {
      facts.set(candidate.studentId, step);
    }
  }
  return facts;
};

const readAllocation: Reader<"allocation"> = async (database, { ids, today }) => {
  const rows = await database.admissionCandidate.findMany({
    where: {
      studentId: { in: ids },
      status: "WAITING",
      deletedAt: null,
      allocationPendingAt: { not: null },
    },
    orderBy: [{ allocationPendingAt: "asc" }, { id: "asc" }],
    select: { studentId: true, allocationPendingAt: true, allocationPendingReason: true },
  });
  const facts: Facts<"allocation"> = new Map();
  for (const row of rows) {
    if (!row.studentId || !row.allocationPendingAt || facts.has(row.studentId)) continue;
    const since = saoPauloDateOnly(row.allocationPendingAt);
    facts.set(row.studentId, {
      since,
      waitingDays: daysBetween(since, today),
      reason: row.allocationPendingReason,
    });
  }
  return facts;
};

const READERS: { [K in Exclude<StudentPendingKind, (typeof FINANCIAL_KINDS)[number]>]: Reader<K> } =
  {
    class: registrationReader("class"),
    contract: registrationReader("contract"),
    documents: readDocuments,
    health: readHealth,
    occurrences: readOccurrences,
    appointments: readAppointments,
    semester: readSemester,
    nextClass: readNextClass,
    placement: readPlacement,
    allocation: readAllocation,
  };

function isFinancial(kind: StudentPendingKind): kind is (typeof FINANCIAL_KINDS)[number] {
  return FINANCIAL_KINDS.some((financial) => financial === kind);
}

/** Facts keyed by student id; students without any selected pending get an empty object. */
export async function readStudentPendingFacts(
  database: Database,
  input: { kinds: readonly StudentPendingKind[]; studentIds: string[]; now: Date },
): Promise<Map<string, StudentPendingFacts>> {
  const kinds = [...new Set(input.kinds)];
  const byStudent = new Map<string, StudentPendingFacts>(input.studentIds.map((id) => [id, {}]));
  if (kinds.length === 0 || input.studentIds.length === 0) return byStudent;
  const scope: Scope = {
    ids: input.studentIds,
    now: input.now,
    today: saoPauloDateOnly(input.now),
  };
  const local = kinds.flatMap((kind) => (isFinancial(kind) ? [] : [kind]));
  const financialKinds = kinds.filter((kind) => isFinancial(kind));
  const [results, financial] = await Promise.all([
    Promise.all(local.map(async (kind) => [kind, await READERS[kind](database, scope)] as const)),
    financialPendingStudentFacts(database, {
      kinds: financialKinds,
      studentIds: input.studentIds,
      now: input.now,
    }),
  ]);
  type Fact = NonNullable<StudentPendingFacts[StudentPendingKind]>;
  const entries: Array<readonly [StudentPendingKind, Map<string, Fact>]> = [
    ...results,
    ...financialKinds.map((kind) => [kind, financial[kind]] as const),
  ];
  for (const [kind, facts] of entries) {
    for (const [studentId, fact] of facts) {
      const current = byStudent.get(studentId);
      if (current) byStudent.set(studentId, { ...current, [kind]: fact });
    }
  }
  return byStudent;
}
