import { z } from "@lazuli/validators";
import { router } from "../../trpc/init.js";
import { app, transaction } from "./transaction.js";
import { personDetail } from "./detail.js";
import { badRequest, notFound } from "../../trpc/errors.js";
import { lockSemester, type OrganizationContext } from "../data.js";
import { applyDecision, configure } from "./command.js";
import { readCentral, type Board } from "./read.js";
import { balanceOf, snapshot } from "./balance.js";
import { scope, decision, settings, review, type Review } from "./contracts.js";

function publicBoard(
  board: Board,
): Omit<Board, "roster"> & { balance: ReturnType<typeof balanceOf> } {
  const { roster: _roster, ...view } = board;
  return { ...view, balance: balanceOf(board, { semesterId: board.semester.id }) };
}
function validateScope(board: Board, input: Review): void {
  const rooms = new Set(board.rooms.map((room) => room.id));
  const students = new Set(
    [...board.people, ...board.unprepared].map((person) => person.studentId),
  );
  if (
    input.roomIds?.some((id) => !rooms.has(id)) ||
    input.studentIds?.some((id) => !students.has(id))
  )
    throw notFound("Seleção indisponível.");
}
async function check(
  ctx: OrganizationContext,
  input: Review,
): Promise<
  { id: string; createdAt: Date; changes: { id: string; version: number }[] } & ReturnType<
    typeof balanceOf
  >
> {
  await lockSemester(ctx, input.semesterId);
  const board = await readCentral(ctx, input.semesterId);
  validateScope(board, input);
  let changes: { id: string; version: number }[] = [];
  if (input.selection) {
    const allowed = new Set(
      board.people
        .filter(
          (person) =>
            (!input.roomIds || (!!person.roomId && input.roomIds.includes(person.roomId))) &&
            (!input.studentIds || input.studentIds.includes(person.studentId)),
        )
        .map((person) => person.id),
    );
    if (input.selection.some((item) => !allowed.has(item.id)))
      throw badRequest("Confirme apenas propostas desta conferência.");
    changes = await applyDecision(ctx, {
      semesterId: input.semesterId,
      selection: input.selection,
      action: "confirm",
    });
    const ids = new Set(changes.map((item) => item.id));
    for (const person of board.people)
      if (ids.has(person.id))
        person.confirmation = { at: ctx.now, by: ctx.staffUser.name, byId: ctx.staffUser.id };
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
  return { ...saved, ...result, changes };
}
export const centralRouter = router({
  board: app.input(scope).query(({ ctx, input }) =>
    transaction(ctx, {
      read: true,
      run: async (context) => publicBoard(await readCentral(context, input.semesterId)),
    }),
  ),
  room: app.input(scope.extend({ roomId: z.string().uuid() })).query(({ ctx, input }) =>
    transaction(ctx, {
      read: true,
      run: async (context) => {
        const board = await readCentral(context, input.semesterId);
        const room = board.rooms.find((candidate) => candidate.id === input.roomId);
        if (!room) throw notFound("Turma indisponível.");
        return {
          room,
          settings: board.settings,
          people: board.people.filter((person) => person.roomId === room.id),
          balance: balanceOf(board, { semesterId: input.semesterId, roomIds: [room.id] }),
        };
      },
    }),
  ),
  /** The semester of a class or of a proposal opened by a link that does not say it. */
  locate: app.input(z.object({ id: z.string().uuid() })).query(async ({ ctx, input }) => {
    const where = { id: input.id, deletedAt: null, semester: { deletedAt: null } };
    const select = { semesterId: true };
    const found =
      (await ctx.db.semesterClassPlan.findFirst({ where, select })) ??
      (await ctx.db.semesterPlacement.findFirst({ where, select }));
    return { semesterId: found?.semesterId ?? null };
  }),
  person: personDetail,
  decide: app
    .input(decision)
    .mutation(({ ctx, input }) =>
      transaction(ctx, { run: (context) => applyDecision(context, input) }),
    ),
  preview: app.input(review.omit({ selection: true })).query(({ ctx, input }) =>
    transaction(ctx, {
      read: true,
      run: async (context) => {
        const board = await readCentral(context, input.semesterId);
        validateScope(board, input);
        return balanceOf(board, input);
      },
    }),
  ),
  check: app
    .input(review)
    .mutation(({ ctx, input }) => transaction(ctx, { run: (context) => check(context, input) })),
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
    .mutation(({ ctx, input }) =>
      transaction(ctx, { run: (context) => configure(context, input) }),
    ),
});
