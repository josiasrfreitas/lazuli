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
import { physicalSeats, isLast, lastStages, placementsFor, roomsFor, type Row } from "./read.js";
import type { Decision, Settings } from "./contracts.js";

const previous = z.object({ previousPlanId: z.string().uuid().nullable() });
async function destinations(ctx: Context, input: Decision, rows: Row[], start: Date) {
  const targets = new Map<string, string | null>();
  if (input.action === "move") for (const row of rows) targets.set(row.id, input.planId);
  if (input.action === "undoExit") for (const row of rows) targets.set(row.id, row.planId);
  if (input.action === "undoMove") {
    const revisions = await ctx.database.semesterPlacementRevision.findMany({
      where: {
        placementId: { in: rows.map((r) => r.id) },
        action: "CENTRAL_move",
        deletedAt: null,
      },
      select: { placementId: true, version: true, snapshot: true },
    });
    const latest = new Map(revisions.map((r) => [r.placementId + ":" + r.version, r.snapshot]));
    for (const row of rows) {
      const result = previous.safeParse(latest.get(row.id + ":" + row.version));
      if (!result.success) throw badRequest("A movimentação já mudou.");
      targets.set(row.id, result.data.previousPlanId);
    }
  }
  if (!targets.size) return targets;
  const rooms = new Map((await roomsFor(ctx, input.semesterId)).map((room) => [room.id, room]));
  const used = await physicalSeats(ctx, [...rooms.values()], start);
  const others = await ctx.database.semesterPlacement.findMany({
    where: {
      semesterId: input.semesterId,
      id: { notIn: rows.map((r) => r.id) },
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
  for (const row of rows) {
    const id = targets.get(row.id);
    if (!id) continue;
    const room = rooms.get(id);
    if (!room) throw notFound("Turma indisponível.");
    if (input.action === "move") {
      assertVersion(room.version, input.planVersion);
      if (row.planId === id) throw badRequest("Escolha outra turma.");
    }
    if (
      !row.stageId ||
      row.stage?.deletedAt ||
      row.stage?.status !== "ACTIVE" ||
      (room.scheduleType !== "PERSONALIZED" && room.stageId !== row.stageId)
    )
      throw badRequest("Escolha uma turma do mesmo estágio.");
    const next = used.get(id) ?? new Set<string>();
    if (next.has(row.studentId)) throw badRequest("Aluno já ocupa uma vaga nesta turma.");
    next.add(row.studentId);
    if (next.size > room.capacity) throw badRequest("Não há vagas para todo o grupo.");
    used.set(id, next);
  }
  return targets;
}
async function stageFor(ctx: Context, input: Decision, rows: Row[]) {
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
  const ids = new Set(rows.map((r) => r.studentId));
  const duplicate = await ctx.database.semesterPlacement.findFirst({
    where: {
      semesterId: input.semesterId,
      studentId: { in: [...ids] },
      trackId: stage.trackId,
      id: { notIn: rows.map((r) => r.id) },
      deletedAt: null,
    },
  });
  if (duplicate || ids.size !== rows.length)
    throw badRequest("Já existe uma proposta nesta trilha.");
  return stage;
}

export async function applyDecision(ctx: Context, input: Decision) {
  const { database: db, staffUser, now } = ctx;
  const semester = await lockSemester(ctx, input.semesterId);
  const expected = new Map(input.selection.map((i) => [i.id, i.version]));
  const rows = await placementsFor(ctx, input.semesterId, [...expected.keys()]);
  if (rows.length !== expected.size) throw notFound("Uma proposta não está mais disponível.");
  for (const row of rows) {
    assertVersion(row.version, expected.get(row.id)!);
    if (row.publishedAt && !["confirm", "unconfirm"].includes(input.action))
      throw badRequest("Retire a publicação na Formação antes de alterar a proposta.");
    if (Boolean(row.declinedAt) !== (input.action === "undoExit"))
      throw badRequest("Confira a situação de saída.");
  }
  const targets = await destinations(ctx, input, rows, semester.startDate);
  const stage = await stageFor(ctx, input, rows);
  const successors = await lastStages(ctx, rows);
  const reset = { confirmedAt: null, confirmedById: null };
  const groups = new Map<
    string,
    { ids: string[]; data: Prisma.SemesterPlacementUncheckedUpdateManyInput }
  >();
  for (const row of rows) {
    const last = isLast(row, successors);
    let data: Prisma.SemesterPlacementUncheckedUpdateManyInput;
    switch (input.action) {
      case "confirm": {
        if (row.confirmedAt) throw badRequest("Confirmação já registrada.");
        if (last && row.finishingDecision !== "CHANGE_TRACK")
          throw badRequest("Decida se o aluno conclui ou segue em outra trilha.");
        if (!row.sourceEnrollmentId && row.mode === "ENTRY")
          throw badRequest("A entrada nova depende da matrícula, do material e da assinatura.");
        data = { confirmedAt: now, confirmedById: staffUser.id };
        break;
      }
      case "unconfirm": {
        if (!row.confirmedAt) throw badRequest("Não há confirmação para desfazer.");
        data = reset;
        break;
      }
      case "move":
      case "undoMove":
        data = { planId: targets.get(row.id) ?? null, classClosurePending: false };
        break;
      case "exit": {
        if (dateOnly(semester.startDate) <= saoPauloDateOnly(now))
          throw badRequest("O semestre já começou. Registre a saída na matrícula do aluno.");
        data = {
          ...reset,
          declinedAt: now,
          declinedReason: input.reason,
          exitLastDay: new Date(input.lastDay),
          exitPending: input.pending,
          exitInformedBy: input.informedBy || null,
          exitSigned: input.signed,
        };
        break;
      }
      case "undoExit":
        data = {
          declinedAt: null,
          declinedReason: null,
          exitLastDay: null,
          exitPending: null,
          exitInformedBy: null,
          exitSigned: null,
          ...(row.finishingDecision === "DONE" ? { finishingDecision: null } : {}),
        };
        break;
      case "finish": {
        if (!last || row.finishingDecision === "CHANGE_TRACK")
          throw badRequest("A conclusão exige o último estágio.");
        data = {
          ...reset,
          declinedAt: now,
          declinedReason: "Conclusão do curso",
          finishingDecision: "DONE",
        };
        break;
      }
      case "stage":
      case "changeTrack": {
        if (!stage) throw notFound("Estágio indisponível.");
        if (
          input.action === "changeTrack" &&
          (!row.sourceProgress ||
            row.sourceProgress.deletedAt ||
            stage.trackId === row.sourceProgress.stage.trackId)
        )
          throw badRequest("Escolha uma trilha diferente da origem.");
        if (input.action === "stage" && (row.stageId || last))
          throw badRequest("Defina apenas um estágio pendente.");
        data = {
          ...reset,
          ...(input.action === "changeTrack" ? { mode: "ADVANCE" as const } : {}),
          stageId: stage.id,
          trackId: stage.trackId,
          planId: null,
          finishingDecision: input.action === "changeTrack" ? "CHANGE_TRACK" : null,
        };
        break;
      }
    }
    const key = JSON.stringify(data);
    const group = groups.get(key) ?? { ids: [], data };
    group.ids.push(row.id);
    groups.set(key, group);
  }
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
export async function configure(ctx: Context, input: Settings) {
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
