import { readMaterialCoverage, soldStages } from "@lazuli/db/material-purchases";
import { stageMaterialAttention } from "@lazuli/domain";
import type { Prisma } from "@lazuli/db";
import { toDateOnlyString, type FinanceDatabase } from "./shared.js";
import { repeatingEnrollments } from "./upcoming-material.js";

const enrollmentSelect = {
  id: true,
  class: {
    select: {
      id: true,
      portalClassName: true,
      scheduleType: true,
      sharedStageId: true,
      semester: { select: { endDate: true } },
      stagePlan: { select: { stageId: true, plannedEndOn: true, deletedAt: true } },
    },
  },
  sourceSemesterPlacements: {
    where: { deletedAt: null, declinedAt: null, semester: { deletedAt: null } },
    orderBy: [{ semester: { startDate: "asc" } }, { effectiveDate: "asc" }, { id: "asc" }],
    take: 1,
    select: { stage: { select: { id: true, name: true } } },
  },
  progressRecords: {
    where: { deletedAt: null },
    orderBy: [{ startDate: "desc" }, { id: "asc" }],
    take: 1,
    select: {
      id: true,
      stage: { select: { id: true, name: true, trackId: true, sequence: true } },
      stagePlan: {
        select: { studentId: true, stageId: true, plannedEndOn: true, deletedAt: true },
      },
    },
  },
} satisfies Prisma.EnrollmentSelect;
type Enrollment = Prisma.EnrollmentGetPayload<{ select: typeof enrollmentSelect }>;
type Progress = Enrollment["progressRecords"][number];
type Stage = { id: string; name: string; sequence: number; trackId: string };
type MaterialNeed = {
  id: string;
  classId: string;
  className: string;
  mode: Enrollment["class"]["scheduleType"];
  currentStage: string;
  nextStage: string | null;
  plannedEndOn: string;
  timing: "soon" | "due";
  stagePending: boolean;
};

/** Read academic plans and organization decisions; finance never advances an enrollment. */
export async function readMaterialNeeds(
  database: FinanceDatabase,
  options: { studentId: string; asOf: string },
): Promise<MaterialNeed[]> {
  const { studentId, asOf } = options;
  const today = new Date(asOf);
  const [active, sales, repeating] = await Promise.all([
    activeEnrollments(database, { studentId, today }),
    readMaterialCoverage(database, [studentId]),
    repeatingEnrollments(database, { studentId, asOf }),
  ]);
  const enrollments = active.filter(({ id }) => !repeating.has(id));
  // Asking for a book that already has a receivable would sell it twice.
  const acquiredStageIds = [...soldStages(sales.get(studentId))];
  const stages = await relevantStages(database, enrollments);
  return enrollments.flatMap((enrollment) =>
    projectMaterialNeed({ enrollment, studentId, asOf, acquiredStageIds, stages }),
  );
}

export async function activeEnrollments(
  database: FinanceDatabase,
  options: { studentId: string; today: Date },
): Promise<Enrollment[]> {
  const { studentId, today } = options;
  return database.enrollment.findMany({
    where: {
      studentId,
      deletedAt: null,
      entryDate: { lte: today },
      OR: [{ exitDate: null }, { exitDate: { gt: today } }],
      class: { deletedAt: null },
    },
    select: {
      ...enrollmentSelect,
      sourceSemesterPlacements: {
        ...enrollmentSelect.sourceSemesterPlacements,
        where: {
          ...enrollmentSelect.sourceSemesterPlacements.where,
          // Same rule as the queues: only a placement with a live stage chooses the book.
          stage: { is: { deletedAt: null } },
          OR: [
            { effectiveDate: { gt: today } },
            { effectiveDate: null, semester: { startDate: { gt: today } } },
          ],
        },
      },
      progressRecords: {
        ...enrollmentSelect.progressRecords,
        where: {
          ...enrollmentSelect.progressRecords.where,
          startDate: { lte: today },
          OR: [{ endDate: null }, { endDate: { gt: today } }],
        },
      },
    },
  });
}

async function relevantStages(
  database: FinanceDatabase,
  enrollments: Enrollment[],
): Promise<Stage[]> {
  const tracks = [
    ...new Set(
      enrollments.flatMap((row) => row.progressRecords.map((progress) => progress.stage.trackId)),
    ),
  ];
  if (tracks.length === 0) return [];
  return database.stage.findMany({
    where: { trackId: { in: tracks }, deletedAt: null },
    select: { id: true, name: true, sequence: true, trackId: true },
    orderBy: { sequence: "asc" },
  });
}

function projectMaterialNeed(input: {
  enrollment: Enrollment;
  studentId: string;
  asOf: string;
  acquiredStageIds: string[];
  stages: Stage[];
}): MaterialNeed[] {
  const { enrollment, studentId, asOf, acquiredStageIds, stages } = input;
  const progress = enrollment.progressRecords[0];
  if (!progress) return [];
  const plannedEndOn = materialPlannedEnd({ enrollment, progress, studentId });
  if (!plannedEndOn) return [];
  const nextResult = nextMaterialStage({ enrollment, progress, stages });
  if (!nextResult) return [];
  const { next } = nextResult;
  const attention = stageMaterialAttention({
    asOf,
    plannedEndOn,
    currentStageId: progress.stage.id,
    nextStageId: next.id,
    acquiredStageIds,
  });
  if (!attention) return [];
  return [
    {
      id: progress.id,
      classId: enrollment.class.id,
      className: enrollment.class.portalClassName,
      mode: enrollment.class.scheduleType,
      currentStage: progress.stage.name,
      nextStage: next.name,
      plannedEndOn,
      ...attention,
    },
  ];
}

/** The stage's own schedule decides when the next book is due, for Regular and PPT alike. */
function materialPlannedEnd(input: {
  enrollment: Enrollment;
  progress: Progress;
  studentId: string;
}): string | null {
  const { enrollment, progress, studentId } = input;
  const ppt = enrollment.class.scheduleType === "PERSONALIZED";
  const plan = ppt ? progress.stagePlan : enrollment.class.stagePlan;
  if (!plan || plan.deletedAt || plan.stageId !== progress.stage.id) return null;
  if (ppt && progress.stagePlan?.studentId !== studentId) return null;
  return toDateOnlyString(plan.plannedEndOn);
}

/**
 * The stage the organization already placed the student in, or else the next stage of the track.
 * A placement in the current stage is a planned repeat, and the track end needs no book.
 */
function nextMaterialStage(input: {
  enrollment: Enrollment;
  progress: Progress;
  stages: Stage[];
}): { next: { id: string; name: string } } | null {
  const { enrollment, progress, stages } = input;
  const placed = enrollment.sourceSemesterPlacements[0]?.stage;
  if (placed?.id === progress.stage.id) return null;
  const next =
    placed ??
    stages.find(
      (stage) =>
        stage.trackId === progress.stage.trackId && stage.sequence > progress.stage.sequence,
    );
  return next ? { next } : null;
}
