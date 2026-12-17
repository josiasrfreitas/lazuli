import { z } from "@lazuli/validators";
import type { Prisma } from "@lazuli/db";
import { saoPauloDateOnly } from "@lazuli/domain";
import { badRequest, notFound } from "../../trpc/errors.js";
import {
  assertVersion,
  dateOnly,
  lockSemester,
  placementRevisionData,
  type OrganizationContext as Context,
} from "../data.js";
import { roomsFor, physicalSeats, type Room } from "./rooms.js";
import { isLast, lastStages, placementsFor, type Row } from "./placements.js";
import type { Decision, Settings } from "./contracts.js";

const previous = z.object({ previousPlanId: z.string().uuid().nullable() });

type Selection = { input: Decision; rows: Row[] };
type Destinations = Map<string, string | null>;
type Stage = { id: string; trackId: string };
type Update = Prisma.SemesterPlacementUncheckedUpdateManyInput;
type Batch = Selection & {
  start: Date;
  targets: Destinations;
  stage: Stage | null;
  successors: Map<string, string | null>;
};
async function targetPlans(ctx: Context, { input, rows }: Selection): Promise<Destinations> {
  const targets = new Map<string, string | null>();
  if (input.action === "move") for (const row of rows) targets.set(row.id, input.planId);
  if (input.action === "undoExit") for (const row of rows) targets.set(row.id, row.planId);
  if (input.action === "undoMove") {
    const revisions = await ctx.database.semesterPlacementRevision.findMany({
      where: {
        placementId: { in: rows.map((item) => item.id) },
        action: "CENTRAL_move",
        deletedAt: null,
      },
      select: { placementId: true, version: true, snapshot: true },
    });
    const latest = new Map(
      revisions.map((item) => [item.placementId + ":" + item.version, item.snapshot]),
    );
    for (const row of rows) {
      const result = previous.safeParse(latest.get(row.id + ":" + row.version));
      if (!result.success) throw badRequest("A movimentação já mudou.");
      targets.set(row.id, result.data.previousPlanId);
    }
  }
  return targets;
}
function validateDestination(row: Row, { input, room }: { input: Decision; room: Room }): void {
  if (input.action === "move") {
    assertVersion(room.version, input.planVersion);
    if (row.planId === room.id) throw badRequest("Escolha outra turma.");
  }
  if (
    !row.stageId ||
    row.stage?.deletedAt ||
    row.stage?.status !== "ACTIVE" ||
    (room.scheduleType !== "PERSONALIZED" && room.stageId !== row.stageId)
  )
    throw badRequest("Escolha uma turma do mesmo estágio.");
}
async function destinations(
  ctx: Context,
  { input, rows, start }: Selection & { start: Date },
): Promise<Destinations> {
  const targets = await targetPlans(ctx, { input, rows });
  if (targets.size === 0) return targets;
  const plans = await roomsFor(ctx, input.semesterId);
  const rooms = new Map(plans.map((room) => [room.id, room]));
  const used = await occupiedSeats(ctx, { input, rows, plans, start });
  for (const row of rows) {
    const id = targets.get(row.id);
    if (!id) continue;
    const room = rooms.get(id);
    if (!room) throw notFound("Turma indisponível.");
    validateDestination(row, { input, room });
    const next = used.get(id) ?? new Set<string>();
    if (next.has(row.studentId)) throw badRequest("Aluno já ocupa uma vaga nesta turma.");
    next.add(row.studentId);
    if (next.size > room.capacity) throw badRequest("Não há vagas para todo o grupo.");
    used.set(id, next);
  }
  return targets;
}
async function stageFor(ctx: Context, { input, rows }: Selection): Promise<Stage | null> {
  if (input.action !== "changeTrack" && input.action !== "stage") return null;
  const stage = await ctx.database.stage.findFirst({
    where: {
      id: input.stageId,
      status: "ACTIVE",
      deletedAt: null,
      track: { status: "ACTIVE", deletedAt: null },
    },
    select: { id: true, trackId: true },
  });
  if (!stage) throw notFound("Estágio indisponível.");
  const ids = new Set(rows.map((item) => item.studentId));
  const duplicate = await ctx.database.semesterPlacement.findFirst({
    where: {
      semesterId: input.semesterId,
      studentId: { in: [...ids] },
      trackId: stage.trackId,
      id: { notIn: rows.map((item) => item.id) },
      deletedAt: null,
    },
  });
  if (duplicate || ids.size !== rows.length)
    throw badRequest("Já existe uma proposta nesta trilha.");
  return stage;
}

async function prepareBatch(ctx: Context, input: Decision): Promise<Batch> {
  const semester = await lockSemester(ctx, input.semesterId);
  const expected = new Map(input.selection.map((item) => [item.id, item.version]));
  const rows = await placementsFor(ctx, {
    semesterId: input.semesterId,
    ids: [...expected.keys()],
  });
  if (rows.length !== expected.size) throw notFound("Uma proposta não está mais disponível.");
  for (const row of rows) {
    assertVersion(row.version, expected.get(row.id)!);
    if (row.publishedAt && !["confirm", "unconfirm"].includes(input.action))
      throw badRequest("Retire a publicação na Formação antes de alterar a proposta.");
    if (input.action === "completeExit" && row.finishingDecision === "DONE")
      throw badRequest("A proposta registra uma conclusão.");
    if (
      Boolean(row.declinedAt) !== (input.action === "undoExit" || input.action === "completeExit")
    )
      throw badRequest("Confira a situação de saída.");
  }

  const start = semester.startDate;
  const targets = await destinations(ctx, { input, rows, start });
  const stage = await stageFor(ctx, { input, rows });
  const successors = await lastStages(ctx, rows);
  return { input, rows, start, targets, stage, successors };
}
const reset = { confirmedAt: null, confirmedById: null };

type Change = { row: Row; last: boolean | null };
function confirm({ row, last }: Change, { now, staffUser }: Context): Update {
  if (row.confirmedAt) throw badRequest("Confirmação já registrada.");
  if (last && row.finishingDecision !== "CHANGE_TRACK")
    throw badRequest("Decida se o aluno conclui ou segue em outra trilha.");
  if (!row.sourceEnrollmentId && row.mode === "ENTRY")
    throw badRequest("A entrada nova depende da matrícula, do material e da assinatura.");
  return { confirmedAt: now, confirmedById: staffUser.id };
}
function exitData(
  input: Extract<Decision, { action: "exit" | "completeExit" }>,
  { start, now }: { start: Date; now: Date },
): Update {
  if (dateOnly(start) <= saoPauloDateOnly(now))
    throw badRequest("O semestre já começou. Registre a saída na matrícula do aluno.");
  const creating = input.action === "exit";
  const data: Update = creating ? { ...reset, declinedAt: now } : {};
  if (creating || input.reason !== undefined) data.declinedReason = input.reason || null;
  if (creating || input.reasonCode !== undefined) data.exitReasonCode = input.reasonCode ?? null;
  if (creating || input.informedBy !== undefined) data.exitInformedBy = input.informedBy || null;
  if (input.lastDay !== undefined) data.exitLastDay = new Date(input.lastDay);
  if (input.pending !== undefined) data.exitPending = input.pending;
  if (input.signed !== undefined) data.exitSigned = input.signed;
  if (!Object.keys(data).length) throw badRequest("Informe os dados da saída.");
  return data;
}
function restore(row: Row): Update {
  return {
    declinedAt: null,
    declinedReason: null,
    exitReasonCode: null,
    exitLastDay: null,
    exitPending: null,
    exitInformedBy: null,
    exitSigned: null,
    ...(row.finishingDecision === "DONE" ? { finishingDecision: null } : {}),
  };
}
function finish({ row, last }: Change, now: Date): Update {
  if (!last || row.finishingDecision === "CHANGE_TRACK")
    throw badRequest("A conclusão exige o último estágio.");
  return {
    ...reset,
    declinedAt: now,
    declinedReason: "Conclusão do curso",
    finishingDecision: "DONE",
  };
}
function stageData({ row, last }: Change, { stage, input }: Batch): Update {
  const changing = input.action === "changeTrack";
  if (!stage) throw notFound("Estágio indisponível.");
  if (
    changing &&
    (!row.sourceProgress ||
      row.sourceProgress.deletedAt ||
      stage.trackId === row.sourceProgress.stage.trackId)
  )
    throw badRequest("Escolha uma trilha diferente da origem.");
  if (!changing && (row.stageId || last)) throw badRequest("Defina apenas um estágio pendente.");
  return {
    ...reset,
    ...(changing
      ? { mode: "ADVANCE" as const, finishingDecision: "CHANGE_TRACK" as const }
      : { finishingDecision: null }),
    stageId: stage.id,
    trackId: stage.trackId,
    planId: null,
  };
}
function moveData(row: Row, targets: Destinations): Update {
  return { planId: targets.get(row.id) ?? null, classClosurePending: false };
}
function unconfirm(row: Row): Update {
  if (!row.confirmedAt) throw badRequest("Não há confirmação para desfazer.");
  return reset;
}
function updateFor({ row, last, ctx }: Change & { ctx: Context }, batch: Batch): Update {
  const { input, start } = batch;
  switch (input.action) {
    case "confirm": {
      return confirm({ row, last }, ctx);
    }
    case "unconfirm": {
      return unconfirm(row);
    }
    case "move":
    case "undoMove": {
      return moveData(row, batch.targets);
    }
    case "completeExit":
    case "exit": {
      return exitData(input, { start, now: ctx.now });
    }
    case "undoExit": {
      return restore(row);
    }
    case "finish": {
      return finish({ row, last }, ctx.now);
    }
    case "stage":
    case "changeTrack": {
      return stageData({ row, last }, batch);
    }
  }
}
type Group = { ids: string[]; data: Update };
function groupedChanges(ctx: Context, batch: Batch): Map<string, Group> {
  const { rows, successors } = batch;
  const groups = new Map<string, Group>();
  for (const row of rows) {
    const last = isLast(row, successors);
    const data = updateFor({ row, last, ctx }, batch);
    const key = JSON.stringify(data);
    const group = groups.get(key) ?? { ids: [], data };
    group.ids.push(row.id);
    groups.set(key, group);
  }
  return groups;
}
export async function applyDecision(
  ctx: Context,
  input: Decision,
): Promise<{ id: string; version: number }[]> {
  const db = ctx.database;
  const batch = await prepareBatch(ctx, input);
  const { rows } = batch;
  const groups = groupedChanges(ctx, batch);
  const before = new Map(rows.map((row) => [row.id, row]));
  const changed = [];
  for (const group of groups.values()) {
    const result = await db.semesterPlacement.updateManyAndReturn({
      where: { semesterId: input.semesterId, deletedAt: null, id: { in: group.ids } },
      data: { ...group.data, version: { increment: 1 } },
    });
    if (result.length !== group.ids.length) throw badRequest("A seleção mudou.");
    changed.push(...result);
  }
  await db.semesterPlacementRevision.createMany({
    data: changed.map((row) => {
      const prior = before.get(row.id)!;
      assertVersion(row.version, prior.version + 1);
      const revision = placementRevisionData(ctx, { row, action: "CENTRAL_" + input.action });
      return {
        ...revision,
        snapshot: {
          ...(revision.snapshot as Prisma.InputJsonObject),
          previousPlanId: prior.planId,
          confirmedAt: row.confirmedAt?.toISOString() ?? null,
          confirmedById: row.confirmedById,
          finishingDecision: row.finishingDecision,
          exitLastDay: row.exitLastDay ? dateOnly(row.exitLastDay) : null,
          exitSigned: row.exitSigned,
          exitInformedBy: row.exitInformedBy,
          exitPending: row.exitPending,
        },
      };
    }),
  });
  return changed.map(({ id, version }) => ({ id, version }));
}
export async function configure(ctx: Context, input: Settings): Promise<{ version: number }> {
  const period = await lockSemester(ctx, input.semesterId);
  assertVersion(period.formationRiskLimit, input.previousMinimum);
  const current = await ctx.database.centralSettings.findUnique({
    where: { semesterId: period.id },
  });
  assertVersion(current?.version ?? 0, input.version);
  const data = { criteria: input.criteria, recordedById: ctx.staffUser.id };
  const changed = await ctx.database.period.updateMany({
    where: { id: period.id, formationRiskLimit: input.previousMinimum },
    data: { formationRiskLimit: input.minimum },
  });
  if (!changed.count) throw badRequest("O mínimo mudou. Atualize a Central.");
  const row = await ctx.database.centralSettings.upsert({
    where: { semesterId: period.id },
    create: { ...data, semesterId: period.id },
    update: { ...data, version: { increment: 1 } },
  });
  return { version: row.version };
}

async function occupiedSeats(
  ctx: Context,
  { input, rows, plans, start }: Selection & { plans: Room[]; start: Date },
): Promise<Map<string, Set<string>>> {
  const used = await physicalSeats(ctx, { rooms: plans, start });
  const others = await ctx.database.semesterPlacement.findMany({
    where: {
      semesterId: input.semesterId,
      id: { notIn: rows.map((item) => item.id) },
      declinedAt: null,
      deletedAt: null,
      student: { deletedAt: null },
    },
    select: { planId: true, studentId: true },
  });
  for (const other of others) {
    if (!other.planId) continue;
    const members = used.get(other.planId) ?? new Set<string>();
    members.add(other.studentId);
    used.set(other.planId, members);
  }
  return used;
}
