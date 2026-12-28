import {
  emptyFormationAcademics,
  readFormationAcademics,
  readNextActiveStageIds,
  type FormationAcademics,
} from "@lazuli/db/formation";
import { readMaterialCoverage, soldStages } from "@lazuli/db/material-purchases";
import {
  formationPlacementBlockers,
  LOW_HEALTH_SCORE,
  saoPauloDateOnly,
  type ContinuityOrigin,
} from "@lazuli/domain";
import type { STUDENT_STATUS_LABELS } from "@lazuli/validators";
import { finance } from "../finance/index.js";
import { dateOnly } from "../semester-organization/data.js";
import { holdsCapability } from "../trpc/rbac.js";
import { notFound } from "../trpc/errors.js";
import { continuityClasses, type ContinuityClass } from "./candidates.js";
import {
  classSlots,
  classTeacher,
  currentStudies,
  type ContinuityContext,
  type Study,
} from "./data.js";
import {
  openEntry,
  openProposals,
  type OpenEntry,
  type OpenProposal,
} from "./formation-proposal.js";
import { recordedMove, type RecordedMove } from "./recorded-move.js";

type Stage = { id: string; name: string };
type OpenStudy = {
  progressId: string;
  enrollmentId: string;
  origin: ContinuityOrigin;
  className: string;
  semesterId: string;
  semester: string;
  semesterEnd: string;
  teacher: string;
  stage: Stage;
  nextStage: Stage | null;
  decision: "APPROVED" | "REPEAT" | null;
  academics: FormationAcademics;
  /** The same signals the formation shows. They inform and never hold the student. */
  signals: string[];
  /** What was already agreed for the next semester, wherever it was recorded. */
  proposal: OpenProposal["choice"] | null;
  move: RecordedMove | null;
};
export type Continuity = {
  student: { id: string; fullName: string; status: keyof typeof STUDENT_STATUS_LABELS };
  today: string;
  studies: OpenStudy[];
  /** The first class of someone who has none under way, already recorded or only proposed. */
  entry: OpenEntry | null;
  classes: ContinuityClass[];
  /** Books already sold to the student, paid or not. */
  ownedStageIds: string[];
  /** Null when this profile does not see the student's contracts. */
  finance: {
    overdueCents: number;
    contracts: {
      id: string;
      startsOn: string | null;
      endsOn: string | null;
      renewable: boolean;
    }[];
  } | null;
};

export async function readContinuity(
  context: ContinuityContext,
  studentId: string,
): Promise<Continuity> {
  const { database, now } = context;
  const student = await database.student.findFirst({
    where: { id: studentId, deletedAt: null },
    select: { id: true, fullName: true, status: true },
  });
  if (!student) throw notFound("Aluno não encontrado.");
  const [studies, classes, coverage, contracts] = await Promise.all([
    openStudies(context, studentId),
    continuityClasses(context, studentId),
    readMaterialCoverage(database, [studentId]),
    financePart(context, studentId),
  ]);
  return {
    student,
    today: saoPauloDateOnly(now),
    studies,
    entry: studies.length > 0 ? null : await firstEntry(context, studentId),
    classes,
    ownedStageIds: [...soldStages(coverage.get(studentId))],
    finance: contracts,
  };
}

const stagePart = (stage?: { id: string; name: string }): Pick<OpenEntry, "stageId" | "stage"> => ({
  stageId: stage?.id ?? null,
  stage: stage?.name ?? null,
});

async function firstEntry(
  context: ContinuityContext,
  studentId: string,
): Promise<OpenEntry | null> {
  const row = await context.database.enrollment.findFirst({
    where: {
      studentId,
      deletedAt: null,
      exitDate: null,
      entryDate: { gt: new Date(saoPauloDateOnly(context.now)) },
    },
    select: {
      entryDate: true,
      class: { select: { portalClassName: true, semester: { select: { endDate: true } } } },
      actions: {
        where: { kind: { in: ["ENTRY", "RETURN"] }, status: "SCHEDULED", deletedAt: null },
        select: { id: true },
      },
      futureSemesterPlacements: {
        where: { deletedAt: null, publishedAt: { not: null } },
        select: { id: true, semesterId: true },
      },
      progressRecords: {
        where: { deletedAt: null },
        orderBy: { startDate: "asc" },
        take: 1,
        select: { stage: { select: { id: true, name: true } } },
      },
    },
    orderBy: { entryDate: "asc" },
  });
  if (!row) return openEntry(context, studentId);
  const placement = row.futureSemesterPlacements[0] ?? null;
  return {
    className: row.class.portalClassName,
    ...stagePart(row.progressRecords[0]?.stage),
    startsOn: dateOnly(row.entryDate),
    semesterEnd: dateOnly(row.class.semester.endDate),
    placement,
    entryActionId: placement ? null : (row.actions[0]?.id ?? null),
  };
}

async function financePart(
  { database, staffUser, now }: ContinuityContext,
  studentId: string,
): Promise<Continuity["finance"]> {
  if (!holdsCapability(staffUser, "contracts-receivables")) return null;
  const [balances, contracts] = await Promise.all([
    finance(database, staffUser.id).studentOverdueTotals({ studentIds: [studentId], now }),
    database.contract.findMany({
      where: { studentId, deletedAt: null, terminatedAt: null },
      select: {
        id: true,
        startsOn: true,
        endsOn: true,
        renewals: { where: { deletedAt: null, terminatedAt: null }, select: { id: true } },
      },
      orderBy: [{ endsOn: "desc" }, { id: "asc" }],
    }),
  ]);
  return {
    overdueCents: balances[0]?.overdueCents ?? 0,
    contracts: contracts.map((row) => ({
      id: row.id,
      startsOn: row.startsOn && dateOnly(row.startsOn),
      endsOn: row.endsOn && dateOnly(row.endsOn),
      renewable: row.renewals.length === 0 && row.endsOn !== null,
    })),
  };
}

async function openStudies(context: ContinuityContext, studentId: string): Promise<OpenStudy[]> {
  const { database, now } = context;
  const studies = await currentStudies(context, studentId);
  const [academics, following, proposals, health] = await Promise.all([
    readFormationAcademics(database, { progressIds: studies.map((study) => study.id), now }),
    readNextActiveStageIds(database, [...new Set(studies.map((study) => study.stageId))]),
    openProposals(context, {
      studentId,
      enrollmentIds: studies.map((study) => study.enrollment.id),
    }),
    database.studentHealthPending.findFirst({
      where: { studentId, deletedAt: null },
      select: { score: true },
    }),
  ]);
  const nextStages = await database.stage.findMany({
    where: { id: { in: [...following.values()].filter((id) => id !== null) } },
    select: { id: true, name: true },
  });
  const stages = new Map(nextStages.map((stage) => [stage.id, stage]));
  const lowHealth = (health?.score ?? LOW_HEALTH_SCORE) < LOW_HEALTH_SCORE;
  const result: OpenStudy[] = [];
  for (const study of studies) {
    result.push(
      openStudy(study, {
        nextStage: stages.get(following.get(study.stageId) ?? "") ?? null,
        academics: academics.get(study.id) ?? emptyFormationAcademics,
        proposal: proposals.get(study.enrollment.id) ?? null,
        lowHealth,
        move: await recordedMove(context, study),
      }),
    );
  }
  return result;
}

/** What a student without a proposal has: nothing decided and nothing holding them back. */
const NO_SIGNALS: OpenProposal["signals"] = {
  continuity: "UNDECIDED",
  staffImpediment: false,
  exitRiskActive: false,
  classClosurePending: false,
};

function recordedDecision({ assessment }: Study): OpenStudy["decision"] {
  return assessment?.confirmedAt && !assessment.deletedAt ? assessment.decision : null;
}

function openStudy(
  study: Study,
  {
    nextStage,
    academics,
    proposal,
    lowHealth,
    move,
  }: {
    nextStage: Stage | null;
    academics: FormationAcademics;
    proposal: OpenProposal | null;
    lowHealth: boolean;
    move: RecordedMove | null;
  },
): OpenStudy {
  const { class: room } = study.enrollment;
  const teacher = classTeacher(room);
  const signals = proposal?.signals ?? NO_SIGNALS;
  return {
    progressId: study.id,
    enrollmentId: study.enrollment.id,
    origin: {
      classId: room.id,
      semesterStart: dateOnly(room.semester.startDate),
      stageId: study.stageId,
      nextStageId: nextStage?.id ?? null,
      scheduleType: room.scheduleType,
      format: room.format,
      teacherId: teacher.id,
      slots: classSlots(room),
    },
    className: room.portalClassName,
    semesterId: room.semester.id,
    semester: room.semester.name,
    semesterEnd: dateOnly(room.semester.endDate),
    teacher: teacher.name,
    stage: { id: study.stage.id, name: study.stage.name },
    nextStage,
    decision: recordedDecision(study),
    academics,
    signals: [
      ...formationPlacementBlockers({
        continuing: true,
        continuity: signals.continuity,
        // The books have their own step in the same conversation.
        materialMissing: false,
        grades: academics.grades,
        attendanceFlagged: academics.attendanceFlagged,
        staffImpediment: signals.staffImpediment,
        exitRiskActive: signals.exitRiskActive,
        classClosurePending: signals.classClosurePending,
      }),
      ...(lowHealth ? ["Saúde do aluno baixa"] : []),
    ],
    proposal: proposal?.choice ?? null,
    move,
  };
}
