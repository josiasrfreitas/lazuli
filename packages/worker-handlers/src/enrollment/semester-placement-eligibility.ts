import type { TransactionClient } from "@lazuli/db";
import { readAssessmentsWithGrades, readNextActiveStageIds } from "@lazuli/db/formation";
import { effectiveTeacherId, type SemesterEligibility } from "@lazuli/domain";
import { dateOnly, type Placement } from "./semester-placement-data.js";

export async function eligibility(
  database: TransactionClient,
  row: Placement,
): Promise<SemesterEligibility> {
  const entryOn = dateOnly(row.entryAction!.effectiveDate);
  const nextStageId = await scheduledNextStageId(database, row);
  const assessmentId = row.sourceProgress?.assessmentId;
  const graded = await readAssessmentsWithGrades(database, assessmentId ? [assessmentId] : []);
  return {
    entryOn,
    semesterId: row.semesterId,
    studentActive:
      (row.student.status === "ACTIVE" || row.student.status === "INTAKE") &&
      !row.student.deletedAt,
    mode: row.mode,
    changeTrack: row.finishingDecision === "CHANGE_TRACK",
    stage:
      row.stage && !row.stage.deletedAt && row.stage.track.status === "ACTIVE"
        ? { id: row.stage.id, trackId: row.stage.trackId }
        : null,
    source: sourceEligibility(row, {
      nextStageId,
      gradesRecorded: Boolean(assessmentId && graded.has(assessmentId)),
    }),
    plan: planEligibility(row, entryOn),
  };
}

async function scheduledNextStageId(
  database: TransactionClient,
  row: Placement,
): Promise<string | null> {
  const stageId = row.sourceProgress?.stageId;
  if (row.mode !== "ADVANCE" || !stageId) return null;
  const successors = await readNextActiveStageIds(database, [stageId]);
  return successors.get(stageId) ?? null;
}

function sourceEligibility(
  row: Placement,
  { nextStageId, gradesRecorded }: { nextStageId: string | null; gradesRecorded: boolean },
): SemesterEligibility["source"] {
  const source = row.sourceProgress;
  const enrollment = row.sourceEnrollment;
  if (!source || !enrollment) return null;
  return {
    semesterId: enrollment.class.semesterId,
    active: !source.deletedAt && !source.endDate && !enrollment.deletedAt && !enrollment.exitDate,
    stageId: source.stageId,
    trackId: source.stage.trackId,
    nextStageId,
    scheduleType: enrollment.class.scheduleType,
    decision: source.assessment?.decision ?? null,
    confirmed: Boolean(source.assessment?.confirmedAt && !source.assessment.deletedAt),
    gradesRecorded,
  };
}
function planEligibility(row: Placement, entryOn: string): SemesterEligibility["plan"] {
  const target = row.enrollment?.class;
  if (!target) return null;
  return {
    scheduleType: target.scheduleType,
    sharedStageId: target.sharedStageId,
    teacherReady: planTeacherReady(target, entryOn),
    active: target.status === "ACTIVE" && !target.deletedAt && !row.enrollment?.deletedAt,
  };
}
function planTeacherReady(
  target: NonNullable<Placement["enrollment"]>["class"],
  entryOn: string,
): boolean {
  const teachers = [target.teacher, ...target.teacherAssignments.map((item) => item.teacher)];
  const teacherId = effectiveTeacherId({
    initialTeacherId: target.teacherId,
    assignments: target.teacherAssignments.map((item) => ({
      teacherId: item.teacherId,
      effectiveDate: dateOnly(item.effectiveDate),
    })),
    departureDates: new Map(
      teachers.map((teacher) => [
        teacher.id,
        teacher.teacherProfile?.departureDate
          ? dateOnly(teacher.teacherProfile.departureDate)
          : null,
      ]),
    ),
    date: entryOn,
  });
  return Boolean(
    teacherId && teachers.some((teacher) => teacher.id === teacherId && !teacher.deletedAt),
  );
}
