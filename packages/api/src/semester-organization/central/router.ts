import { readFormationAcademics } from "@lazuli/db/formation";
import { TRPCError } from "@trpc/server";
import { z } from "@lazuli/validators";
import type { Prisma, TransactionClient } from "@lazuli/db";
import { adminProcedure, router } from "../../trpc/init.js";
import type { Context, StaffUser } from "../../trpc/context.js";
import { badRequest, notFound } from "../../trpc/errors.js";
import { lockSemester, type OrganizationContext } from "../data.js";
import { applyDecision, configure } from "./command.js";
import { readCentral, type Board } from "./read.js";
import { balanceOf, snapshot } from "./balance.js";
import { scope, decision, settings, review, type Review } from "./contracts.js";

function historyEntry<T extends { action: string; snapshot: Prisma.JsonValue }>({
  snapshot: before,
  ...revision
}: T): Omit<T, "snapshot"> & { placed: boolean; changeTrack: boolean } {
  const state = snapshotFields(before);
  return {
    ...revision,
    /** Being in the proposal is not being in a class yet. */
    placed: Boolean(state.planId),
    changeTrack:
      revision.action === "CENTRAL_changeTrack" ||
      (revision.action === "CONTINUITY" && state.finishingDecision === "CHANGE_TRACK"),
  };
}

const app = adminProcedure.use(({ ctx, next }) => {
  if ((ctx.client ?? "app") !== "app" || (ctx.staffUser.client ?? "app") !== "app")
    throw new TRPCError({ code: "FORBIDDEN" });
  return next();
});
type Actor = Context & { staffUser: StaffUser };
function transaction<T>(
  ctx: Actor,
  run: (context: OrganizationContext) => Promise<T>,
  read = false,
) {
  return ctx.db.$transaction(
    (database: TransactionClient) =>
      run({ database, staffUser: ctx.staffUser, now: ctx.now ?? new Date() }),
    { timeout: 30000, ...(read ? { isolationLevel: "RepeatableRead" as const } : {}) },
  );
}
function publicBoard(board: Board) {
  const { roster: _roster, ...view } = board;
  return { ...view, balance: balanceOf(board, { semesterId: board.semester.id }) };
}
function validateScope(board: Board, input: Review) {
  const rooms = new Set(board.rooms.map((room) => room.id));
  const students = new Set([...board.people, ...board.unprepared].map((p) => p.studentId));
  if (
    input.roomIds?.some((id) => !rooms.has(id)) ||
    input.studentIds?.some((id) => !students.has(id))
  )
    throw notFound("Seleção indisponível.");
}
async function check(ctx: OrganizationContext, input: Review) {
  await lockSemester(ctx, input.semesterId);
  const board = await readCentral(ctx, input.semesterId);
  validateScope(board, input);
  if (input.selection) {
    const allowed = new Set(
      board.people
        .filter(
          (p) =>
            (!input.roomIds || (!!p.roomId && input.roomIds.includes(p.roomId))) &&
            (!input.studentIds || input.studentIds.includes(p.studentId)),
        )
        .map((p) => p.id),
    );
    if (input.selection.some((item) => !allowed.has(item.id)))
      throw badRequest("Confirme apenas propostas desta conferência.");
    const changes = await applyDecision(ctx, {
      semesterId: input.semesterId,
      selection: input.selection,
      action: "confirm",
    });
    const ids = new Set(changes.map((item) => item.id));
    for (const p of board.people)
      if (ids.has(p.id))
        p.confirmation = { at: ctx.now, by: ctx.staffUser.name, byId: ctx.staffUser.id };
  }
  const result = balanceOf(board, input);
  const saved = await ctx.database.centralCheck.create({
    data: {
      semesterId: input.semesterId,
      recordedById: ctx.staffUser.id,
      createdAt: ctx.now,
      snapshot: result,
    },
    select: { id: true, createdAt: true },
  });
  return { ...saved, ...result };
}
const snapshotFields = (snapshot: Prisma.JsonValue): Prisma.JsonObject =>
  snapshot && typeof snapshot === "object" && !Array.isArray(snapshot) ? snapshot : {};

export const centralRouter = router({
  board: app
    .input(scope)
    .query(({ ctx, input }) =>
      transaction(
        ctx,
        async (context) => publicBoard(await readCentral(context, input.semesterId)),
        true,
      ),
    ),
  room: app.input(scope.extend({ roomId: z.string().uuid() })).query(({ ctx, input }) =>
    transaction(
      ctx,
      async (context) => {
        const board = await readCentral(context, input.semesterId);
        const room = board.rooms.find((r) => r.id === input.roomId);
        if (!room) throw notFound("Turma indisponível.");
        return {
          room,
          settings: board.settings,
          people: board.people.filter((p) => p.roomId === room.id),
          balance: balanceOf(board, { semesterId: input.semesterId, roomIds: [room.id] }),
        };
      },
      true,
    ),
  ),
  person: app.input(scope.extend({ id: z.string().uuid() })).query(({ ctx, input }) =>
    transaction(
      ctx,
      async (context) => {
        const board = await readCentral(context, input.semesterId);
        const person = board.people.find((r) => r.id === input.id);
        if (!person) throw notFound("Proposta não encontrada.");
        const { continuityReason } = await context.database.semesterPlacement.findUniqueOrThrow({
          where: { id: input.id },
          select: { continuityReason: true },
        });
        const history = await context.database.semesterPlacementRevision.findMany({
          where: { placementId: input.id },
          select: {
            action: true,
            snapshot: true,
            version: true,
            createdAt: true,
            recordedBy: { select: { name: true } },
          },
          orderBy: { version: "desc" },
        });
        const stages = await context.database.stage.findMany({
          where: {
            status: "ACTIVE",
            deletedAt: null,
            track: { status: "ACTIVE", deletedAt: null },
          },
          select: {
            id: true,
            name: true,
            trackId: true,
            sequence: true,
            track: { select: { name: true } },
          },
          orderBy: [{ trackId: "asc" }, { sequence: "asc" }],
        });
        const progress = await context.database.pedagogicalProgress.findMany({
          where: { enrollment: { studentId: person.studentId, deletedAt: null } },
          select: {
            id: true,
            startDate: true,
            endDate: true,
            stage: { select: { name: true } },
            enrollment: {
              select: {
                class: { select: { portalClassName: true, semester: { select: { name: true } } } },
              },
            },
          },
          orderBy: { startDate: "desc" },
        });
        const academics = await readFormationAcademics(context.database, {
          progressIds: progress.map((p) => p.id),
          now: context.now,
        });
        return {
          person,
          awaitingSchoolResponse:
            !person.entry &&
            !person.exit &&
            person.finishing !== "done" &&
            !person.confirmation &&
            !continuityReason &&
            !person.publishedAt,
          history: history.map((revision) => historyEntry(revision)),
          stages,
          progress: progress.map((p) => ({ ...p, academics: academics.get(p.id) ?? null })),
          settings: board.settings,
        };
      },
      true,
    ),
  ),
  decide: app
    .input(decision)
    .mutation(({ ctx, input }) => transaction(ctx, (context) => applyDecision(context, input))),
  preview: app.input(review.omit({ selection: true })).query(({ ctx, input }) =>
    transaction(
      ctx,
      async (context) => {
        const board = await readCentral(context, input.semesterId);
        validateScope(board, input);
        return balanceOf(board, input);
      },
      true,
    ),
  ),
  check: app
    .input(review)
    .mutation(({ ctx, input }) => transaction(ctx, (context) => check(context, input))),
  checks: app.input(scope).query(async ({ ctx, input }) => {
    const rows = await ctx.db.centralCheck.findMany({
      where: { ...input, deletedAt: null },
      select: {
        id: true,
        createdAt: true,
        snapshot: true,
        recordedBy: { select: { id: true, name: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return rows.map(({ snapshot: value, ...row }) => ({ ...row, ...snapshot.parse(value) }));
  }),
  configure: app
    .input(settings)
    .mutation(({ ctx, input }) => transaction(ctx, (context) => configure(context, input))),
});
