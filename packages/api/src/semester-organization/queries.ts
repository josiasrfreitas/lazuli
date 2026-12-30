import { placementRiskList, shownRisks, type ShownRisk } from "@lazuli/db/placement-risk";
import { formationAttention, readFormationSignals, type FormationAttention } from "./attention.js";
import { responsibilitySelect, usualTeacherOn } from "../teachers/responsibility.js";
import { sql } from "kysely";
import {
  assumesContinuityWithoutRecords,
  decidedIndividually,
  saoPauloDateOnly,
  followsOwnClass,
  formationPlacementBlockers,
  formationContractWarnings,
  formationMaterialWarnings,
  periodConfirmation,
  type PeriodConfirmation,
  semesterPlacementBlockers,
  type SemesterEligibility,
} from "@lazuli/domain";
import { z } from "@lazuli/validators";
import type { Prisma, Period } from "@lazuli/db";
import { readAssessmentsWithGrades, readNextActiveStageIds } from "@lazuli/db/formation";
import {
  contractCoverage,
  semesterContractSelect,
  type ContractCoverage,
  type NextSemester,
  type SemesterContract,
} from "./contract-coverage.js";
import { conflictBlockers, placementConflicts, type EnrollmentConflict } from "./membership.js";
import { studentsAwaitingContract } from "./awaiting-contract.js";
import { leadObstacles } from "./lead-obstacles.js";
import {
  dateOnly,
  readSlots,
  readClassPlans,
  type ClassPlan,
  type OrganizationContext,
} from "./data.js";

const ISO_TIME_START_INDEX = 11;
const ISO_MINUTE_END_INDEX = 16;

const PLACEMENT_COLUMNS = [
  "placement.id",
  "placement.version",
  "placement.student_id as studentId",
  "placement.semester_id as semesterId",
  "placement.plan_id as planId",
  "placement.stage_id as stageId",
  "placement.track_id as trackId",
  "placement.source_progress_id as sourceProgressId",
  "placement.source_enrollment_id as sourceEnrollmentId",
  "placement.mode",
  "placement.finishingDecision",
  "placement.notes",
  "placement.attention_note as attentionNote",
  "placement.class_closure_pending as classClosurePending",
  "placement.continuity",
  "placement.continuity_reason as continuityReason",
  "placement.effective_date as effectiveDate",
  "placement.declined_at as declinedAt",
  "placement.declined_reason as declinedReason",
  "placement.published_at as publishedAt",
  "placement.published_evidence as publishedEvidence",
  "placement.enrollment_id as enrollmentId",
  "placement.entry_action_id as entryActionId",
  "placement.source_exit_action_id as sourceExitActionId",
  "entry.status as entryStatus",
  "publisher.name as publishedBy",
  "student.full_name as studentName",
  "student.status as studentStatus",
  "student.deleted_at as studentDeletedAt",
  "targetStage.internal_code as stageCode",
  "targetStage.name as stageName",
  "targetStage.sequence as targetSequence",
  "targetStage.track_id as targetTrackId",
  "targetStage.deleted_at as stageDeletedAt",
  "targetTrack.status as trackStatus",
  "source.entry_date as sourceEntryDate",
  "source.exit_date as sourceExitDate",
  "source.deleted_at as sourceDeletedAt",
  "sourceClass.schedule_type as sourceScheduleType",
  "sourceClass.portal_class_name as sourceClassName",
  "sourceClass.id as sourceClassId",
  "sourceClass.semester_id as sourceSemesterId",
  "progress.stage_id as sourceStageId",
  "progress.end_date as progressEndDate",
  "progress.deleted_at as progressDeletedAt",
  "progress.assessment_id as assessmentId",
  "progress.stage_plan_id as stagePlanId",
  "sourceStage.track_id as sourceTrackId",
  "sourceStage.sequence as sourceSequence",
  "sourceStage.internal_code as sourceStageCode",
  "sourceStage.name as sourceStageName",
  "assessment.decision",
  "assessment.confirmed_at as confirmedAt",
  "assessment.deleted_at as assessmentDeletedAt",
  "assessment.version as assessmentVersion",
] as const;

type PlacementModel = Prisma.SemesterPlacementGetPayload<Prisma.SemesterPlacementDefaultArgs>;
type ClassModel = Prisma.ClassGetPayload<Prisma.ClassDefaultArgs>;
type StudentModel = Prisma.StudentGetPayload<Prisma.StudentDefaultArgs>;
type TrackModel = Prisma.TrackGetPayload<Prisma.TrackDefaultArgs>;
type AssessmentModel = Prisma.StageAssessmentGetPayload<Prisma.StageAssessmentDefaultArgs>;
type ActionModel = Prisma.EnrollmentActionGetPayload<Prisma.EnrollmentActionDefaultArgs>;
export type PlacementRow = {
  id: string;
  version: number;
  studentId: string;
  semesterId: string;
  planId: string | null;
  stageId: string | null;
  trackId: string | null;
  sourceProgressId: string | null;
  sourceEnrollmentId: string | null;
  mode: PlacementModel["mode"];
  finishingDecision: string | null;
  notes: string | null;
  attentionNote: string | null;
  classClosurePending: boolean;
  exitRiskActive: boolean;
  /** Each open risk with its period, for whoever resolves one to know which. */
  risks: ShownRisk[];
  continuity: PlacementModel["continuity"];
  continuityReason: string | null;
  effectiveDate: Date | null;
  declinedAt: Date | null;
  declinedReason: string | null;
  publishedAt: Date | null;
  publishedEvidence: Prisma.JsonValue;
  enrollmentId: string | null;
  entryActionId: string | null;
  sourceExitActionId: string | null;
  entryStatus: ActionModel["status"] | null;
  publishedBy: string | null;
  studentName: string;
  studentAge: number | null;
  studentStatus: StudentModel["status"];
  studentDeletedAt: Date | null;
  stageCode: string | null;
  stageName: string | null;
  targetSequence: number | null;
  targetTrackId: string | null;
  stageDeletedAt: Date | null;
  trackStatus: TrackModel["status"] | null;
  sourceEntryDate: Date | null;
  sourceExitDate: Date | null;
  sourceDeletedAt: Date | null;
  sourceScheduleType: ClassModel["scheduleType"] | null;
  sourceClassName: string | null;
  sourceClassId: string | null;
  sourceSemesterId: string | null;
  sourceStageId: string | null;
  progressEndDate: Date | null;
  progressDeletedAt: Date | null;
  assessmentId: string | null;
  stagePlanId: string | null;
  sourceTrackId: string | null;
  sourceSequence: number | null;
  sourceNextStageId: string | null;
  sourceGradesRecorded: boolean;
  sourceStageCode: string | null;
  sourceStageName: string | null;
  decision: AssessmentModel["decision"] | null;
  confirmedAt: Date | null;
  assessmentDeletedAt: Date | null;
  assessmentVersion: number | null;
};

function riskOf(
  kept: boolean,
  listed: ShownRisk[],
): Pick<PlacementRow, "exitRiskActive" | "risks"> {
  const risks = shownRisks(kept, listed);
  return { exitRiskActive: risks.length > 0, risks };
}

export async function readPlacementRows(
  context: OrganizationContext,
  semesterId: string,
): Promise<PlacementRow[]> {
  const rows = await context.database.$kysely
    .selectFrom("SemesterPlacement as placement")
    .innerJoin("Student as student", "student.id", "placement.student_id")
    .leftJoin("Stage as targetStage", "targetStage.id", "placement.stage_id")
    .leftJoin("Track as targetTrack", "targetTrack.id", "targetStage.track_id")
    .leftJoin("Enrollment as source", "source.id", "placement.source_enrollment_id")
    .leftJoin("Class as sourceClass", "sourceClass.id", "source.class_id")
    .leftJoin("PedagogicalProgress as progress", "progress.id", "placement.source_progress_id")
    .leftJoin("Stage as sourceStage", "sourceStage.id", "progress.stage_id")
    .leftJoin("StageAssessment as assessment", "assessment.id", "progress.assessment_id")
    .leftJoin("EnrollmentAction as entry", "entry.id", "placement.entry_action_id")
    .leftJoin("User as publisher", "publisher.id", "placement.published_by_id")
    .select(PLACEMENT_COLUMNS)
    .select("placement.exit_risk_active as keptRisk")
    .select(sql<ShownRisk[]>`${sql.raw(placementRiskList("placement"))}`.as("listedRisks"))
    .select(
      sql<
        number | null
      >`extract(year from age(${saoPauloDateOnly(context.now)}::date, student.birth_date))::int`.as(
        "studentAge",
      ),
    )
    .where("placement.semester_id", "=", semesterId)
    .where("placement.deleted_at", "is", null)
    .orderBy("student.full_name")
    .execute();
  const advancingSources = rows.flatMap((row) =>
    row.mode === "ADVANCE" && row.sourceStageId ? [row.sourceStageId] : [],
  );
  const assessmentIds = rows.flatMap((row) => (row.assessmentId ? [row.assessmentId] : []));
  const [successors, graded] = await Promise.all([
    readNextActiveStageIds(context.database, [...new Set(advancingSources)]),
    readAssessmentsWithGrades(context.database, [...new Set(assessmentIds)]),
  ]);
  return rows.map(({ keptRisk, listedRisks, ...row }) => ({
    ...row,
    ...riskOf(keptRisk, listedRisks),
    publishedEvidence: row.publishedEvidence as Prisma.JsonValue,
    sourceNextStageId: successors.get(row.sourceStageId ?? "") ?? null,
    sourceGradesRecorded: graded.has(row.assessmentId ?? ""),
  }));
}
const evidenceSchema = z.object({
  assessmentId: z.string().nullable(),
  stagePlanId: z.string().nullable(),
});
export function placementEligibility(
  row: PlacementRow,
  options: {
    plan: ClassPlan | null;
    entryOn: string;
    cohortAdvance?: boolean;
  },
): SemesterEligibility {
  const { plan, entryOn } = options;

  return {
    entryOn,
    semesterId: row.semesterId,
    studentActive:
      (row.studentStatus === "ACTIVE" || row.studentStatus === "INTAKE") && !row.studentDeletedAt,
    mode: row.mode,
    changeTrack: row.finishingDecision === "CHANGE_TRACK",
    cohortAdvance: options.cohortAdvance ?? false,
    stage: eligibilityStage(row),
    plan: eligibilityPlan(plan),
    source: eligibilitySource(row, entryOn),
  };
}

function eligibilityStage(row: PlacementRow): SemesterEligibility["stage"] {
  if (
    !row.stageId ||
    !row.targetTrackId ||
    row.targetSequence === null ||
    row.stageDeletedAt ||
    row.trackStatus !== "ACTIVE"
  )
    return null;
  return { id: row.stageId, trackId: row.targetTrackId };
}

function eligibilityPlan(plan: ClassPlan | null): SemesterEligibility["plan"] {
  if (!plan) return null;
  return {
    scheduleType: plan.scheduleType,
    sharedStageId: plan.sharedStageId,
    teacherReady: plan.teacherReady,
    active: plan.active,
  };
}

function eligibilitySource(row: PlacementRow, entryOn: string): SemesterEligibility["source"] {
  if (
    !row.sourceProgressId ||
    !row.sourceStageId ||
    !row.sourceTrackId ||
    row.sourceSequence === null ||
    !row.sourceScheduleType ||
    !row.sourceSemesterId
  )
    return null;
  return {
    semesterId: row.sourceSemesterId,
    active: sourceActive(row, entryOn),
    stageId: row.sourceStageId,
    trackId: row.sourceTrackId,
    nextStageId: row.sourceNextStageId,
    scheduleType: row.sourceScheduleType,
    decision: row.decision,
    confirmed: Boolean(row.confirmedAt && !row.assessmentDeletedAt),
    gradesRecorded: row.sourceGradesRecorded,
  };
}

function sourceActive(row: PlacementRow, entryOn: string): boolean {
  return (
    !row.sourceDeletedAt &&
    !row.progressDeletedAt &&
    !row.sourceExitDate &&
    !row.progressEndDate &&
    Boolean(row.sourceEntryDate && dateOnly(row.sourceEntryDate) <= entryOn)
  );
}

export function placementBlockers(
  row: PlacementRow,
  options: {
    plan: ClassPlan | null;
    entryOn: string;
    cohortAdvance?: boolean;
  },
): string[] {
  if (placementAlreadySettled(row)) return [];
  const blockers = semesterPlacementBlockers(placementEligibility(row, options));
  if (publishedEvidenceChanged(row))
    blockers.push("O plano ou a avaliação PPT mudou após a publicação");
  if (row.publishedAt && row.entryStatus !== "SCHEDULED")
    blockers.push("A entrada programada mudou");
  return blockers;
}

function placementAlreadySettled(row: PlacementRow): boolean {
  return Boolean(
    row.declinedAt ||
    (row.publishedAt &&
      (row.entryStatus === "APPLIED" ||
        (row.entryStatus === "SCHEDULED" && decidedIndividually(row.publishedEvidence)) ||
        (!row.entryActionId && row.enrollmentId))),
  );
}

function publishedEvidenceChanged(row: PlacementRow): boolean {
  const evidence = evidenceSchema.safeParse(row.publishedEvidence);
  return Boolean(
    row.publishedAt &&
    row.mode === "CONTINUE" &&
    evidence.success &&
    (evidence.data.assessmentId !== row.assessmentId ||
      evidence.data.stagePlanId !== row.stagePlanId),
  );
}
const sourceClassSelect = {
  id: true,
  ...responsibilitySelect,
  scheduleSlots: {
    where: { deletedAt: null },
    select: { weekday: true, startTime: true, endTime: true },
  },
} satisfies Prisma.ClassSelect;
type SourceClass = Prisma.ClassGetPayload<{ select: typeof sourceClassSelect }>;
const waitingLeadSelect = {
  id: true,
  fullName: true,
  studentId: true,
  stageId: true,
  scheduleType: true,
  format: true,
  notes: true,
  allocationPendingReason: true,
  allocationPlanId: true,
  stage: { select: { name: true, internalCode: true } },
  allocationPlan: { select: { id: true, name: true, classId: true, semesterId: true } },
} satisfies Prisma.AdmissionCandidateSelect;
type WaitingLead = Prisma.AdmissionCandidateGetPayload<{ select: typeof waitingLeadSelect }>;
type Slots = ReturnType<typeof readSlots>;
type PlacementView = Omit<PlacementRow, "sourceNextStageId" | "sourceGradesRecorded"> &
  ContractCoverage & {
    /** Advance or repeat accepted because the source stage has no grade and no decision. */
    continuityAssumed: boolean;
    attention: FormationAttention;
    confirmation: PeriodConfirmation;
    sourceSchedule: Slots;
    sourceTeacher: string | null;
    /** An enrollment to end or to use as the origin before this one can be published. */
    conflict: EnrollmentConflict | null;
    blockers: string[];
    /** What stays pending without holding the publication, also once it is made. */
    warnings: string[];
  };
type SemesterView = {
  semester: Period;
  nextSemester: NextSemester | null;
  waitingLeads: Array<WaitingLead>;
  plans: ClassPlan[];
  placements: PlacementView[];
  studentsTotal: number;
  studentsProposed: number;
};

export async function readSemester(
  context: OrganizationContext,
  semesterId: string,
): Promise<SemesterView> {
  const [semester, plans, rows] = await Promise.all([
    context.database.period.findUniqueOrThrow({ where: { id: semesterId } }),
    readClassPlans(context, semesterId),
    readPlacementRows(context, semesterId),
  ]);
  const [relations, signals, conflicts, obstacles, awaiting] = await Promise.all([
    semesterRelations(context, { semester, rows }),
    readFormationSignals(context, rows),
    placementConflicts(context, semesterId),
    leadObstacles(context, rows),
    studentsAwaitingContract(context.database, semesterId),
  ]);
  const { contracts, sourceClasses, nextSemester, waitingLeads } = relations;
  const byStudent = new Map<string, typeof contracts>();
  for (const contract of contracts) {
    const group = byStudent.get(contract.studentId);
    if (group) group.push(contract);
    else byStudent.set(contract.studentId, [contract]);
  }
  const byPlan = new Map(plans.map((item) => [item.id, item]));
  const placements = rows.map((row) =>
    placementView(context, {
      row,
      semester,
      contracts: byStudent.get(row.studentId) ?? [],
      signals,
      conflict: conflicts.get(row.id) ?? null,
      awaitingContract: awaiting.has(row.studentId),
      leadObstacle: obstacles.get(row.id) ?? null,
      nextSemester,
      sourceClass: sourceClasses.find((group) => group.id === row.sourceClassId) ?? null,
      plan: byPlan.get(row.planId ?? "") ?? null,
    }),
  );
  const total = await context.database.$kysely
    .selectFrom("Student")
    .select(sql<number>`count(*)::int`.as("count"))
    .where("deleted_at", "is", null)
    .executeTakeFirstOrThrow();
  const placedStudentIds = new Set(placements.map((item) => item.studentId));
  return {
    semester,
    nextSemester,
    waitingLeads: waitingLeads.filter(
      (lead) => !lead.studentId || !placedStudentIds.has(lead.studentId),
    ),
    plans,
    placements,
    studentsTotal: total.count,
    studentsProposed: placedStudentIds.size,
  };
}

type PlacementViewOptions = {
  signals: Awaited<ReturnType<typeof readFormationSignals>>;
  row: PlacementRow;
  conflict: EnrollmentConflict | null;
  /** In, and the re-enrollment still waits for the contract. */
  awaitingContract: boolean;
  /** What a waiting lead lacks to enroll. */
  leadObstacle: string | null;
  semester: Period;
  contracts: SemesterContract[];
  nextSemester: NextSemester | null;
  sourceClass: SourceClass | null;
  plan: ClassPlan | null;
};

function placementView(context: OrganizationContext, options: PlacementViewOptions): PlacementView {
  const { row, conflict, semester, contracts, nextSemester, sourceClass, plan } = options;
  const coverageDate = placementCoverageDate(row, { semester, now: context.now });
  const attention = formationAttention({
    row,
    semester,
    coverageDate,
    contracts,
    signals: options.signals,
  });
  const continuing = row.mode !== "ENTRY" && followsOwnClass(row.sourceClassId, plan);
  const followsClass = continuing || row.classClosurePending;
  const warnings = placementWarnings(row, { attention, continuing: followsClass });
  const reviewReasons = formationPlacementBlockers({
    ...attention,
    classClosurePending: row.classClosurePending,
    continuing: followsClass,
    continuity: row.continuity,
    exitRiskActive: row.exitRiskActive,
    staffImpediment: Boolean(row.attentionNote?.trim()),
  });
  const settled = row.declinedAt || (!row.classClosurePending && placementAlreadySettled(row));
  const blockers = settled
    ? []
    : [
        ...enrollmentBlockers(options),
        ...reviewReasons,
        ...placementViewBlockers(context, { row, semester, plan, continuing }),
      ];
  const {
    sourceNextStageId: _nextStageId,
    sourceGradesRecorded: _gradesRecorded,
    ...placement
  } = row;
  return {
    ...placement,
    continuityAssumed: continuityAssumed(row, { semester, plan }),
    attention,
    confirmation: viewConfirmation(row, {
      continuing,
      blockers,
      pending: warnings.contract.length > 0,
      awaitingContract: options.awaitingContract,
    }),
    ...contractCoverage(contracts, { row, semester, nextSemester, coverageDate }),
    sourceSchedule: sourceSchedule(sourceClass),
    sourceTeacher: sourceClass ? (usualTeacherOn(sourceClass, context.now)?.name ?? null) : null,
    conflict,
    blockers,
    warnings: [...warnings.contract, ...warnings.book],
  };
}

function enrollmentBlockers({ conflict, leadObstacle }: PlacementViewOptions): string[] {
  return [...conflictBlockers(conflict), ...(leadObstacle ? [leadObstacle] : [])];
}

/** Neither holds the entry, and only the contract keeps the confirmation pending. */
function placementWarnings(
  row: PlacementRow,
  { attention, continuing }: { attention: FormationAttention; continuing: boolean },
): { contract: string[]; book: string[] } {
  if (row.declinedAt) return { contract: [], book: [] };
  const input = { ...attention, continuing };
  return { contract: formationContractWarnings(input), book: formationMaterialWarnings(input) };
}

function continuityAssumed(
  row: PlacementRow,
  { semester, plan }: { semester: Period; plan: ClassPlan | null },
): boolean {
  const entryOn = dateOnly(row.effectiveDate ?? semester.startDate);
  return assumesContinuityWithoutRecords(placementEligibility(row, { plan, entryOn }));
}

function viewConfirmation(
  row: PlacementRow,
  {
    blockers,
    ...state
  }: { continuing: boolean; blockers: string[]; pending: boolean; awaitingContract: boolean },
): PlacementView["confirmation"] {
  if (row.classClosurePending && !row.declinedAt) return "BLOCKED";
  return periodConfirmation({
    continuity: z.enum(["CHANGE", "LEAVING", "STAY", "UNDECIDED"]).parse(row.continuity),
    declined: Boolean(row.declinedAt),
    enrolled: Boolean(
      row.publishedAt && (row.entryStatus === "SCHEDULED" || placementAlreadySettled(row)),
    ),
    ...state,
    ready: Boolean(row.planId) && blockers.length === 0,
  });
}

function placementCoverageDate(
  row: PlacementRow,
  { semester, now }: { semester: Period; now: Date },
): string {
  const entryDate = dateOnly(row.effectiveDate ?? semester.startDate);
  return row.publishedAt && row.entryStatus !== "SCHEDULED"
    ? [saoPauloDateOnly(now), entryDate].toSorted().at(-1)!
    : entryDate;
}

function sourceSchedule(sourceClass: SourceClass | null): Slots {
  return (
    sourceClass?.scheduleSlots.map((slot) => ({
      weekday: slot.weekday,
      startTime: slot.startTime.toISOString().slice(ISO_TIME_START_INDEX, ISO_MINUTE_END_INDEX),
      endTime: slot.endTime.toISOString().slice(ISO_TIME_START_INDEX, ISO_MINUTE_END_INDEX),
    })) ?? []
  );
}

function placementViewBlockers(
  context: OrganizationContext,
  {
    row,
    semester,
    plan,
    continuing,
  }: {
    continuing: boolean;
    row: PlacementRow;
    semester: Period;
    plan: ClassPlan | null;
  },
): string[] {
  const entryOn = dateOnly(row.effectiveDate ?? semester.startDate);
  const blockers = pendingPlacementBlockers(row, {
    entryOn,
    semester,
    today: saoPauloDateOnly(context.now),
  });
  if (plan?.startsOn && entryOn < dateOnly(plan.startsOn))
    blockers.push("A entrada antecede o início da turma.");
  return [...blockers, ...placementBlockers(row, { plan, entryOn, cohortAdvance: continuing })];
}

function pendingPlacementBlockers(
  row: PlacementRow,
  { entryOn, semester, today }: { entryOn: string; semester: Period; today: string },
): string[] {
  if (row.publishedAt) return [];
  const blockers: string[] = [];
  if (row.declinedAt) return blockers;
  if (entryOn < today) blockers.push("Revise a vigência: a data proposta já passou");
  if (outsideSemester(entryOn, semester)) blockers.push("Vigência fora do período letivo");
  return blockers;
}

function outsideSemester(entryOn: string, semester: Period): boolean {
  return entryOn < dateOnly(semester.startDate) || entryOn > dateOnly(semester.endDate);
}

type SemesterRelations = {
  contracts: SemesterContract[];
  sourceClasses: SourceClass[];
  nextSemester: NextSemester | null;
  waitingLeads: WaitingLead[];
};

async function semesterRelations(
  context: OrganizationContext,
  { semester, rows }: { semester: Period; rows: PlacementRow[] },
): Promise<SemesterRelations> {
  const [contracts, sourceClasses, nextSemester, waitingLeads] = await Promise.all([
    context.database.contract.findMany({
      where: {
        studentId: { in: rows.map((row) => row.studentId) },
        deletedAt: null,
        terminatedAt: null,
      },
      select: semesterContractSelect,
      orderBy: { endsOn: "desc" },
    }),
    context.database.class.findMany({
      where: {
        id: {
          in: [...new Set(rows.flatMap((row) => (row.sourceClassId ? [row.sourceClassId] : [])))],
        },
      },
      select: sourceClassSelect,
    }),
    context.database.period.findFirst({
      where: { deletedAt: null, startDate: { gt: semester.endDate } },
      orderBy: { startDate: "asc" },
      select: { id: true, name: true, startDate: true, endDate: true },
    }),
    context.database.admissionCandidate.findMany({
      where: {
        deletedAt: null,
        status: "WAITING",
        allocationPendingAt: { not: null },
        OR: [{ allocationPlanId: null }, { allocationPlan: { semesterId: semester.id } }],
      },
      select: waitingLeadSelect,
      orderBy: { allocationPendingAt: "asc" },
    }),
  ]);
  return { contracts, sourceClasses, nextSemester, waitingLeads };
}
