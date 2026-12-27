import type { Prisma } from "@lazuli/db";
import {
  CLASS_REFERENCE_CAPACITY,
  saoPauloDateOnly,
  type ContinuityCandidate,
} from "@lazuli/domain";
import { dateOnly, readSlots } from "../semester-organization/data.js";
import {
  classSelect,
  classSlots,
  classTeacher,
  type ClassRow,
  type ContinuityContext,
} from "./data.js";

export type ContinuityClass = Omit<ContinuityCandidate, "slots"> & {
  slots: ReturnType<typeof readSlots>;
  planId: string | null;
  name: string;
  stage: string | null;
  teacher: string | null;
  semesterId: string;
  semester: string;
  semesterEnd: string;
  /** First day someone can enter it from now on. */
  opensOn: string;
  capacity: number;
  taken: number;
};

const planSelect = {
  id: true,
  name: true,
  classId: true,
  sourceClassId: true,
  scheduleType: true,
  format: true,
  sharedStageId: true,
  teacherId: true,
  startsOn: true,
  slots: true,
  teacher: { select: { name: true } },
  sharedStage: { select: { name: true } },
  semester: { select: { id: true, name: true, startDate: true, endDate: true } },
  placements: {
    where: {
      deletedAt: null,
      declinedAt: null,
      publishedAt: null,
      student: { deletedAt: null },
    },
    select: { studentId: true },
  },
} satisfies Prisma.SemesterClassPlanSelect;
type PlanRow = Prisma.SemesterClassPlanGetPayload<{ select: typeof planSelect }>;

const latest = (...dates: (string | null)[]): string =>
  dates
    .filter((date) => date !== null)
    .toSorted()
    .at(-1)!;

/** Every class that still receives students, open or only planned, with its seats on entry day. */
export async function continuityClasses(
  { database, now }: ContinuityContext,
  studentId: string,
): Promise<ContinuityClass[]> {
  const today = saoPauloDateOnly(now);
  const semester = { deletedAt: null, endDate: { gte: new Date(today) } };
  const [classes, plans] = await Promise.all([
    database.class.findMany({
      where: { deletedAt: null, status: "ACTIVE", semester },
      select: {
        ...classSelect,
        enrollments: {
          where: {
            deletedAt: null,
            student: { deletedAt: null },
            OR: [{ exitDate: null }, { exitDate: { gt: new Date(today) } }],
          },
          select: {
            studentId: true,
            entryDate: true,
            exitDate: true,
            actions: {
              where: { status: "SCHEDULED", kind: { in: ["PAUSE", "EXIT"] } },
              select: { effectiveDate: true },
            },
          },
        },
      },
    }),
    database.semesterClassPlan.findMany({
      where: { deletedAt: null, closedAt: null, semester },
      select: planSelect,
    }),
  ]);
  const plansByClass = new Map(plans.map((plan) => [plan.classId, plan]));
  return [
    ...classes.map((row) =>
      openClass(row, { today, studentId, plan: plansByClass.get(row.id) ?? null }),
    ),
    ...plans
      .filter((plan) => !plan.classId)
      .map((plan) => plannedClass(plan, { today, studentId })),
  ];
}

type Membership = {
  studentId: string;
  entryDate: Date;
  exitDate: Date | null;
  actions: { effectiveDate: Date }[];
};

function occupiesOn(row: Membership, day: string): boolean {
  return (
    dateOnly(row.entryDate) <= day &&
    (!row.exitDate || dateOnly(row.exitDate) > day) &&
    row.actions.every((action) => dateOnly(action.effectiveDate) > day)
  );
}

/** Who will be there the day it opens, enrolled or only proposed, besides this student. */
function expectedMembers(
  row: { enrollments: Membership[] },
  { plan, opensOn, studentId }: { plan: PlanRow | null; opensOn: string; studentId: string },
): number {
  const members = new Set([
    ...row.enrollments.filter((item) => occupiesOn(item, opensOn)).map((item) => item.studentId),
    ...(plan?.placements ?? []).map((item) => item.studentId),
  ]);
  members.delete(studentId);
  return members.size;
}

function openClass(
  row: ClassRow & { enrollments: Membership[] },
  { today, studentId, plan }: { today: string; studentId: string; plan: PlanRow | null },
): ContinuityClass {
  const opensOn = latest(
    today,
    dateOnly(row.semester.startDate),
    row.startDate && dateOnly(row.startDate),
  );
  const taken = expectedMembers(row, { plan, opensOn, studentId });
  const teacher = classTeacher(row);
  const capacity = row.scheduleType === "VIP" ? 1 : row.capacity;
  return {
    key: row.id,
    classId: row.id,
    planId: plan?.id ?? null,
    previousClassId: row.previousClassId ?? plan?.sourceClassId ?? null,
    name: row.portalClassName,
    scheduleType: row.scheduleType,
    format: row.format,
    stageId: row.sharedStageId,
    stage: row.sharedStage?.name ?? null,
    teacherId: teacher.id,
    teacher: teacher.name,
    slots: classSlots(row),
    ...semesterFields(row.semester),
    opensOn,
    capacity,
    taken,
    full: taken >= capacity,
  };
}

function plannedClass(
  plan: PlanRow,
  { today, studentId }: { today: string; studentId: string },
): ContinuityClass {
  const members = new Set(plan.placements.map((item) => item.studentId));
  members.delete(studentId);
  const capacity = plan.scheduleType === "VIP" ? 1 : CLASS_REFERENCE_CAPACITY;
  return {
    key: plan.id,
    classId: null,
    planId: plan.id,
    previousClassId: plan.sourceClassId,
    name: plan.name,
    scheduleType: plan.scheduleType,
    format: plan.format,
    stageId: plan.sharedStageId,
    stage: plan.sharedStage?.name ?? null,
    teacherId: plan.teacherId,
    teacher: plan.teacher?.name ?? null,
    slots: readSlots(plan.slots),
    ...semesterFields(plan.semester),
    opensOn: latest(
      today,
      dateOnly(plan.semester.startDate),
      plan.startsOn && dateOnly(plan.startsOn),
    ),
    capacity,
    taken: members.size,
    full: members.size >= capacity,
  };
}

function semesterFields(
  semester: ClassRow["semester"],
): Pick<ContinuityClass, "semesterId" | "semester" | "semesterStart" | "semesterEnd"> {
  return {
    semesterId: semester.id,
    semester: semester.name,
    semesterStart: dateOnly(semester.startDate),
    semesterEnd: dateOnly(semester.endDate),
  };
}
