import type { Prisma } from "@lazuli/db";
import { SemesterPlacementMode } from "@lazuli/db/prisma";
import { exitRiskReasonSchema, z } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import type { OrganizationContext as Context } from "../data.js";
import type { Decision } from "./contracts.js";
import type { Row } from "./placements.js";

const id = z.string().uuid().nullable();
const date = z
  .string()
  .datetime()
  .transform((value) => new Date(value))
  .nullable();
const base = z.object({
  planId: id,
  trackId: id,
  stageId: id,
  mode: z.nativeEnum(SemesterPlacementMode),
  classClosurePending: z.boolean(),
  finishingDecision: z.string().nullable(),
  confirmedAt: date,
  confirmedById: id,
  declinedAt: date,
  declinedReason: z.string().nullable(),
  exitReasonCode: exitRiskReasonSchema.nullable(),
  exitLastDay: date,
  exitPending: z.string().nullable(),
  exitSigned: z.boolean().nullable(),
  exitInformedBy: z.string().nullable(),
});
// Revisions written before these fields existed leave them as they are.
const state = z.union([
  base.extend({ effectiveDate: date, sourceEnrollmentId: id, sourceProgressId: id }),
  base,
]);
export function priorState(row: Row): z.input<typeof state> {
  return {
    planId: row.planId,
    trackId: row.trackId,
    stageId: row.stageId,
    mode: row.mode,
    classClosurePending: row.classClosurePending,
    finishingDecision: row.finishingDecision,
    confirmedAt: row.confirmedAt?.toISOString() ?? null,
    confirmedById: row.confirmedById,
    declinedAt: row.declinedAt?.toISOString() ?? null,
    declinedReason: row.declinedReason,
    exitReasonCode: row.exitReasonCode,
    exitLastDay: row.exitLastDay?.toISOString() ?? null,
    exitPending: row.exitPending,
    exitSigned: row.exitSigned,
    exitInformedBy: row.exitInformedBy,
    effectiveDate: row.effectiveDate?.toISOString() ?? null,
    sourceEnrollmentId: row.sourceEnrollmentId,
    sourceProgressId: row.sourceProgressId,
  };
}
const snapshot = z.object({ previous: state });
const legacyMove = z.object({ previousPlanId: id });
export type Restorations = Map<string, z.infer<typeof state>>;
const reversible = [
  "confirm",
  "unconfirm",
  "move",
  "exit",
  "finish",
  "stage",
  "changeTrack",
  "completeExit",
  "undoExit",
  "undoMove",
];

function accepts(action: string, command: Decision["action"]): boolean {
  if (command === "undoMove") return action === "CENTRAL_move";
  if (command === "undoExit") return action === "CENTRAL_exit" || action === "CENTRAL_finish";
  return reversible.some((name) => action === "CENTRAL_" + name);
}

function readPrevious(
  row: Row,
  {
    revision,
    command,
  }: { revision: { action: string; snapshot: Prisma.JsonValue }; command: Decision["action"] },
): z.infer<typeof state> | null {
  const parsed = snapshot.safeParse(revision.snapshot);
  if (parsed.success) {
    if (row.publishedAt && !["CENTRAL_confirm", "CENTRAL_unconfirm"].includes(revision.action))
      throw badRequest("Retire a publicação na Formação antes de alterar a proposta.");
    return parsed.data.previous;
  }
  const legacy = legacyMove.safeParse(revision.snapshot);
  if (command === "undoMove" && legacy.success) {
    return {
      ...state.parse(priorState(row)),
      planId: legacy.data.previousPlanId,
      classClosurePending: false,
    };
  }
  return null;
}

export async function restorations(
  { database }: Context,
  { input, rows }: { input: Decision; rows: Row[] },
): Promise<Restorations> {
  const result: Restorations = new Map();
  if (!["undo", "undoMove", "undoExit"].includes(input.action)) return result;
  const revisions = await database.semesterPlacementRevision.findMany({
    where: { OR: rows.map(({ id, version }) => ({ placementId: id, version })), deletedAt: null },
    select: { placementId: true, action: true, snapshot: true },
  });
  const latest = new Map(revisions.map((item) => [item.placementId, item]));
  for (const row of rows) {
    const revision = latest.get(row.id);
    if (revision && accepts(revision.action, input.action)) {
      const prior = readPrevious(row, { revision, command: input.action });
      if (prior) {
        result.set(row.id, prior);
        continue;
      }
    }
    if (input.action !== "undoExit") throw badRequest("Não é possível desfazer esta revisão.");
  }
  return result;
}

export async function restoredStages(
  { database }: Context,
  { rows, previous }: { rows: Row[]; previous: Restorations },
): Promise<Map<string, NonNullable<Row["stage"]>>> {
  const changed = rows.filter(
    (row) => previous.has(row.id) && previous.get(row.id)?.stageId !== row.stageId,
  );
  if (changed.length === 0) return new Map();
  const ids = new Set<string>();
  const pairs = new Set<string>();
  for (const row of rows) {
    const prior = previous.get(row.id);
    const trackId = prior ? prior.trackId : row.trackId;
    if (!trackId) continue;
    const key = row.studentId + ":" + trackId;
    if (pairs.has(key)) throw badRequest("Já existe uma proposta nesta trilha.");
    pairs.add(key);
  }
  const conflicts = await database.semesterPlacement.findFirst({
    where: {
      semesterId: changed[0]!.semesterId,
      deletedAt: null,
      id: { notIn: rows.map((row) => row.id) },
      OR: changed.flatMap((row) => {
        const prior = previous.get(row.id)!;
        if (prior.stageId) ids.add(prior.stageId);
        return prior.trackId ? [{ studentId: row.studentId, trackId: prior.trackId }] : [];
      }),
    },
  });
  if (conflicts) throw badRequest("Já existe uma proposta nesta trilha.");
  const stages = await database.stage.findMany({
    where: {
      id: { in: [...ids] },
      status: "ACTIVE",
      deletedAt: null,
      track: { status: "ACTIVE", deletedAt: null },
    },
    include: { track: true },
  });
  if (stages.length !== ids.size) throw badRequest("Estágio indisponível.");
  return new Map(stages.map((stage) => [stage.id, stage]));
}
