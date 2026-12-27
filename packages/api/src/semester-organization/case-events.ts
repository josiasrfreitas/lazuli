import {
  closePlacementRisks,
  openPlacementRisk,
  withRisk,
  type ShownRisk,
} from "@lazuli/db/placement-risk";
import { lockRegistrations } from "@lazuli/db/registrations";
import { visibleNotes } from "../notes/scope.js";
import { reachesAll } from "../trpc/rbac.js";
import { requireStudentAgreement, readStudentAgreements } from "../finance/index.js";
import type { Prisma } from "@lazuli/db";
import { enrolledOn } from "@lazuli/db/enrollment-on";
import { hasFormationSignal, LOW_HEALTH_SCORE, saoPauloDateOnly } from "@lazuli/domain";
import type { FormationCaseInput } from "@lazuli/validators";
import { workspaceClasses } from "../teacher-workspace/read.js";
import { badRequest, notFound } from "../trpc/errors.js";
import {
  assertVersion,
  lockSemester,
  recordPlacementRevision,
  type OrganizationContext,
} from "./data.js";

type TeacherCase = {
  id: string;
  semesterId: string;
  semester: { name: string };
  stage: { internalCode: string } | null;
  caseEvents: { narrative: string; createdAt: Date; verbalReport: boolean | null }[];
};
export async function teacherPlacements(
  context: OrganizationContext,
  studentId: string,
): Promise<TeacherCase[]> {
  const today = new Date(saoPauloDateOnly(context.now));
  const assigned = await workspaceClasses(context);
  const classes = assigned.filter((group) => group.current);
  const enrollment = {
    ...enrolledOn(today),
    classId: { in: classes.map((group) => group.id) },
  };
  return context.database.semesterPlacement.findMany({
    where: {
      studentId,
      student: { deletedAt: null },
      deletedAt: null,
      declinedAt: null,
      OR: [{ sourceEnrollment: enrollment }, { enrollment }],
      semester: { deletedAt: null, endDate: { gte: today } },
    },
    select: {
      id: true,
      semesterId: true,
      semester: { select: { name: true } },
      stage: { select: { internalCode: true } },
      caseEvents: {
        where: { kind: "RISK", recordedById: context.staffUser.id },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 1,
        select: { narrative: true, createdAt: true, verbalReport: true },
      },
    },
    orderBy: [{ semester: { startDate: "asc" } }, { id: "asc" }],
  });
}

type Placement = Prisma.SemesterPlacementGetPayload<Prisma.SemesterPlacementDefaultArgs> & {
  risks: ShownRisk[];
};
type CaseChange = Omit<Prisma.SemesterPlacementUpdateInput, "exitRiskActive"> & {
  /** "signal" is a new one; "keep" only makes sure there is one. */
  risk?: "signal" | "keep" | { close: ShownRisk["id"][] };
};
type Review = Extract<FormationCaseInput, { kind: "REVIEW" }>;

/** Only what was on the screen: one risk needs no name, and of several each has to be named. */
function closed({ risks }: Placement, seen: Review["risks"]): ShownRisk["id"][] {
  const open = risks.map(({ id }) => id);
  if (!seen && open.length > 1)
    throw badRequest(
      "Há risco aberto em mais de um período. Atualize a página e diga qual foi resolvido.",
    );
  const known = seen ? open.filter((id) => seen.includes(id)) : open;
  if (known.length === 0 && open.length > 0)
    throw badRequest("O risco em aberto mudou. Atualize a página antes de resolver.");
  return known;
}

function reviewRisk(row: Placement, { reassessment, risks }: Review): CaseChange {
  if (!row.exitRiskActive && row.continuity !== "LEAVING")
    throw badRequest("Não há risco de saída em aberto.");
  const resolved = reassessment === "RESOLVED";
  return {
    risk: resolved ? { close: closed(row, risks) } : "keep",
    ...(resolved && row.continuity === "LEAVING"
      ? { continuity: "UNDECIDED", continuityReason: null }
      : {}),
  };
}

function assertCaseState(row: Placement, input: FormationCaseInput): void {
  if ("version" in input) assertVersion(row.version, input.version);
  if (!["BLOCK", "SCHEDULE_RISK", "RISK"].includes(input.kind) && !hasFormationSignal(row))
    throw badRequest("Registre uma sinalização antes de registrar uma intervenção.");
}

function changeRequestState(
  row: Placement,
  input: Extract<FormationCaseInput, { kind: "CHANGE_REQUEST" }>,
): CaseChange {
  return {
    continuity: "CHANGE",
    continuityReason: [input.outcome, input.narrative].join(" · "),
    ...(row.exitRiskActive || row.continuity === "LEAVING" ? { risk: "keep" as const } : {}),
  };
}

function stateChange(row: Placement, input: FormationCaseInput): CaseChange | null {
  assertCaseState(row, input);
  switch (input.kind) {
    case "CHANGE_REQUEST": {
      return changeRequestState(row, input);
    }
    case "RETRACT_REQUEST": {
      if (row.continuity !== "CHANGE") throw badRequest("Não há pedido de troca em aberto.");
      return { continuity: "UNDECIDED", continuityReason: null };
    }
    case "SCHEDULE_RISK":
    case "BLOCK": {
      return { attentionNote: input.narrative };
    }
    case "UNBLOCK": {
      if (!row.attentionNote) throw badRequest("Não há impedimento da equipe em aberto.");
      return { attentionNote: null };
    }
    case "RISK": {
      return { risk: "signal" };
    }
    case "REVIEW": {
      return reviewRisk(row, input);
    }
    default: {
      return null;
    }
  }
}

type EventData = Pick<
  Prisma.SemesterPlacementEventUncheckedCreateInput,
  | "noteId"
  | "noteVersion"
  | "placementId"
  | "recordedById"
  | "kind"
  | "narrative"
  | "riskReason"
  | "verbalReport"
  | "outcome"
  | "reassessment"
  | "nextOwner"
  | "renegotiationId"
  | "renewalId"
>;

function eventReferences(
  input: FormationCaseInput,
): Pick<EventData, "renegotiationId" | "renewalId" | "noteId" | "noteVersion"> {
  const reference = "reference" in input ? input.reference : null;
  const note = input.kind === "RISK" ? input.note : null;
  return {
    noteId: note ? note.id : null,
    noteVersion: note ? note.version : null,
    renegotiationId: reference?.type === "renegotiation" ? reference.id : null,
    renewalId: reference?.type === "renewal" ? reference.id : null,
  };
}

function eventData(
  input: FormationCaseInput,
  actor: Pick<EventData, "placementId" | "recordedById">,
): EventData {
  return {
    ...actor,
    kind: input.kind,
    narrative: input.narrative,
    riskReason: input.kind === "RISK" ? (input.riskReason ?? null) : null,
    verbalReport: input.kind === "RISK" ? (input.verbalReport ?? null) : null,
    outcome: "outcome" in input ? input.outcome : null,
    reassessment: input.kind === "REVIEW" ? input.reassessment : null,
    nextOwner: input.kind === "HANDOFF" ? input.nextOwner : null,
    ...eventReferences(input),
  };
}

function riskScore(
  context: OrganizationContext,
  studentId: string,
): Promise<{ score: number | null } | null> {
  return context.database.studentHealthPending.findFirst({
    where: { studentId, deletedAt: null, score: { lt: LOW_HEALTH_SCORE } },
    select: { score: true },
  });
}

async function alreadyRecorded(
  context: OrganizationContext,
  { id, entry }: { id: string; entry: EventData },
): Promise<boolean> {
  const previous = await context.database.semesterPlacementEvent.findUnique({
    where: { id },
  });
  if (previous) {
    if (Object.entries(entry).some(([key, value]) => previous[key as keyof typeof entry] !== value))
      throw badRequest("Este registro já foi utilizado.");
    return true;
  }
  return false;
}

async function checkTeacherAccess(
  context: OrganizationContext,
  { row, kind }: { row: Placement; kind: FormationCaseInput["kind"] },
): Promise<void> {
  if (reachesAll(context.staffUser)) return;
  const allowed = await teacherPlacements(context, row.studentId);
  if (kind !== "RISK" || !allowed.some((item) => item.id === row.id))
    throw notFound("Proposta fora das suas atribuições.");
}

/**
 * The student before the proposal, as in the student's page: the other way round, each would wait
 * for what the other holds. The proposal is read only then, so its version is the current one.
 */
async function lockedPlacement(
  context: OrganizationContext,
  { id, semesterId }: FormationCaseInput,
): Promise<Prisma.SemesterPlacementGetPayload<Prisma.SemesterPlacementDefaultArgs> | null> {
  const { semesterPlacement } = context.database;
  await lockSemester(context, semesterId);
  const where = { id, semesterId, deletedAt: null, declinedAt: null };
  const owner = await semesterPlacement.findFirst({ where, select: { studentId: true } });
  if (!owner) return null;
  await lockRegistrations(context.database, [owner.studentId]);
  return semesterPlacement.findFirst({ where });
}

export async function appendCaseEvent(
  context: OrganizationContext,
  input: FormationCaseInput,
): Promise<void> {
  const saved = await lockedPlacement(context, input);
  const [row] = saved ? await withRisk(context.database, [saved]) : [];
  if (!row) throw notFound("Proposta indisponível para acompanhamento.");
  await checkTeacherAccess(context, { row, kind: input.kind });
  const entry = eventData(input, { placementId: row.id, recordedById: context.staffUser.id });
  if (await alreadyRecorded(context, { id: input.eventId, entry })) return;
  await checkRiskNote(context, { input, studentId: row.studentId });
  const change = stateChange(row, input);
  if ("reference" in input && input.reference)
    await requireStudentAgreement(context.database, {
      studentId: row.studentId,
      reference: input.reference,
    });
  const health = input.kind === "RISK" ? await riskScore(context, row.studentId) : null;
  await context.database.semesterPlacementEvent.create({
    data: {
      ...entry,
      id: input.eventId,
      createdAt: context.now,
      healthScore: health?.score ?? null,
    },
  });
  if (change) await saveChange(context, { row, change, input });
}

async function saveChange(
  context: OrganizationContext,
  { row, change, input }: { row: Placement; change: CaseChange; input: FormationCaseInput },
): Promise<void> {
  const about = await applyChange(context, { row, change });
  await recordPlacementRevision(context, {
    id: row.id,
    action: input.kind,
    risk: about && { eventId: input.eventId, about },
  });
}

/** Tells which risks the change is about, when it is about any. */
async function applyChange(
  { database }: OrganizationContext,
  { row, change }: { row: Placement; change: CaseChange },
): Promise<ShownRisk["id"][] | undefined> {
  const { risk, ...data } = change;
  const { id, studentId } = row;
  await database.semesterPlacement.update({
    where: { id },
    data: { ...data, version: { increment: 1 } },
  });
  if (!risk) return undefined;
  if (typeof risk === "string")
    return openPlacementRisk(database, { id, studentId, isSignal: risk === "signal" });
  await closePlacementRisks(database, { id, studentId, risks: risk.close });
  return risk.close;
}

export async function caseFinanceOptions(
  context: OrganizationContext,
  id: string,
): ReturnType<typeof readStudentAgreements> {
  const row = await context.database.semesterPlacement.findFirstOrThrow({
    where: { id, deletedAt: null },
    select: { studentId: true },
  });
  return readStudentAgreements(context.database, row.studentId);
}

async function checkRiskNote(
  context: OrganizationContext,
  { input, studentId }: { input: FormationCaseInput; studentId: string },
): Promise<void> {
  if (input.kind === "RISK" && input.note) {
    const note = await context.database.noteRevision.findFirst({
      where: {
        noteId: input.note.id,
        version: input.note.version,
        note: { ...visibleNotes(context.staffUser), studentId },
      },
      select: { id: true },
    });
    if (!note) throw notFound("Nota não encontrada.");
  }
}
