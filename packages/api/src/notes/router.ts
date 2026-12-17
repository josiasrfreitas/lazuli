import { conflict, visibleNotes } from "./scope.js";
import { syncFiles } from "./files.js";
import { TRPCError } from "@trpc/server";
import type { Prisma, TransactionClient } from "@lazuli/db";
import { validNoteBody } from "@lazuli/domain";
import { allowedSubjects, mayChangeNote, noteSubjects } from "@lazuli/auth/capabilities";
import { z } from "@lazuli/validators";
import { adminProcedure, router } from "../trpc/init.js";
import type { StaffUser } from "../trpc/context.js";
import { notFound } from "../trpc/errors.js";

const uuid = z.string().uuid();
const fileIds = z
  .array(uuid)
  .max(10)
  .refine((ids) => new Set(ids).size === ids.length)
  .optional();
const owner = z.union([
  z.object({ studentId: uuid }).strict(),
  z.object({ classId: uuid }).strict(),
  z.object({ planId: uuid }).strict(),
]);
const identity = z.object({ id: uuid });
const expected = identity.extend({ version: z.number().int().positive() });
const content = z.object({
  subject: z.string().default("GENERAL"),
  body: z.string().refine(validNoteBody, "Use apenas texto, negrito, itálico e listas."),
});
const app = adminProcedure.use(({ ctx, next }) => {
  if ((ctx.client ?? "app") !== "app" || (ctx.staffUser.client ?? "app") !== "app")
    throw new TRPCError({ code: "FORBIDDEN" });
  return next();
});
function assertSubject(actor: StaffUser, subject: string) {
  if (!allowedSubjects(actor.role).some((key) => key === subject))
    throw new TRPCError({ code: "FORBIDDEN" });
}
function scope(input: z.infer<typeof owner>): Prisma.NoteWhereInput {
  return "classId" in input
    ? { OR: [input, { plan: { classId: input.classId, deletedAt: null } }] }
    : input;
}
async function requireOwner(db: TransactionClient, input: z.infer<typeof owner>) {
  const select = { id: true };
  const found =
    "classId" in input
      ? await db.class.findUnique({ where: { id: input.classId }, select })
      : "studentId" in input
        ? await db.student.findUnique({ where: { id: input.studentId }, select })
        : await db.semesterClassPlan.findUnique({ where: { id: input.planId }, select });
  if (!found) throw notFound("Registro não encontrado.");
}
export async function revise(
  db: TransactionClient,
  actor: StaffUser,
  input: z.infer<typeof expected>,
  change: z.infer<typeof content> | null,
  now: Date,
  ids?: string[] | undefined,
) {
  const current = await db.note.findFirst({ where: { ...visibleNotes(actor), id: input.id } });
  if (!current) throw notFound("Nota não encontrada.");
  if (!mayChangeNote(actor, current)) throw new TRPCError({ code: "FORBIDDEN" });
  if (current.version !== input.version) conflict();
  if (change) assertSubject(actor, change.subject);
  const result = await db.note.updateMany({
    where: { ...input, deletedAt: null },
    data: change
      ? {
          ...change,
          ...(change.subject === "GENERAL" ? {} : { profileSlot: null }),
          version: { increment: 1 },
        }
      : { deletedAt: now, profileSlot: null },
  });
  if (!result.count) conflict();
  const attached = await syncFiles(db, input.id, actor.id, change ? ids : [], now);
  if (change)
    await db.noteRevision.create({
      data: {
        ...change,
        fileIds: attached,
        noteId: input.id,
        editorId: actor.id,
        version: input.version + 1,
      },
    });
  return { id: input.id, version: input.version + (change ? 1 : 0) };
}
export const notesRouter = router({
  subjects: app.query(({ ctx }) =>
    allowedSubjects(ctx.staffUser.role).map((key) => ({ key, label: noteSubjects[key].label })),
  ),
  list: app.input(owner).query(({ ctx, input }) =>
    ctx.db.note.findMany({
      where: { AND: [visibleNotes(ctx.staffUser), scope(input)] },
      include: {
        attachments: {
          where: { deletedAt: null },
          select: {
            file: { select: { id: true, fileName: true, byteLength: true, contentType: true } },
          },
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }),
  ),
  count: app
    .input(owner)
    .query(({ ctx, input }) =>
      ctx.db.note.count({ where: { AND: [visibleNotes(ctx.staffUser), scope(input)] } }),
    ),
  history: app.input(identity).query(({ ctx, input }) =>
    ctx.db.noteRevision.findMany({
      where: { noteId: input.id, note: visibleNotes(ctx.staffUser) },
      orderBy: { version: "desc" },
    }),
  ),
  create: app.input(content.extend({ owner, fileIds })).mutation(({ ctx, input }) =>
    ctx.db.$transaction(async (db) => {
      const { owner: target, fileIds: ids, ...fields } = input;
      assertSubject(ctx.staffUser, fields.subject);
      await requireOwner(db, target);
      const note = await db.note.create({
        data: {
          ...target,
          ...fields,
          authorId: ctx.staffUser.id,
          occurredAt: ctx.now ?? new Date(),
          revisions: {
            create: { ...fields, fileIds: ids ?? [], version: 1, editorId: ctx.staffUser.id },
          },
        },
        select: { id: true, version: true },
      });
      await syncFiles(db, note.id, ctx.staffUser.id, ids, ctx.now ?? new Date());
      return note;
    }),
  ),
  edit: app
    .input(expected.merge(content.extend({ subject: z.string(), fileIds })))
    .mutation(({ ctx, input: { id, version, fileIds: ids, ...fields } }) =>
      ctx.db.$transaction((db) =>
        revise(db, ctx.staffUser, { id, version }, fields, ctx.now ?? new Date(), ids),
      ),
    ),
  restore: app.input(expected).mutation(({ ctx, input }) =>
    ctx.db.$transaction(async (db) => {
      const now = ctx.now ?? new Date();
      const where = {
        ...visibleNotes(ctx.staffUser),
        ...input,
        deletedAt: { gt: new Date(now.getTime() - 30 * 86400000) },
      };
      const note = await db.note.findFirst({
        where,
        include: { revisions: { where: { version: input.version }, select: { fileIds: true } } },
      });
      if (!note || !mayChangeNote(ctx.staffUser, note)) throw notFound("Nota não encontrada.");
      const restored = await db.note.updateMany({ where, data: { deletedAt: null } });
      if (!restored.count) conflict();
      await syncFiles(db, note.id, ctx.staffUser.id, note.revisions[0]?.fileIds, now);
      return input;
    }),
  ),
  remove: app
    .input(expected)
    .mutation(({ ctx, input }) =>
      ctx.db.$transaction((db) => revise(db, ctx.staffUser, input, null, ctx.now ?? new Date())),
    ),
});
