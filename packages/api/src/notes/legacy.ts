import type { TransactionClient } from "@lazuli/db";
import { importLegacyNotes } from "@lazuli/db/legacy-notes";
import type { studentUpdateNotesInputSchema, z } from "@lazuli/validators";
import { notFound } from "../trpc/errors.js";
import { conflict } from "./scope.js";

export function profileNote(body: string, authorId: string) {
  return {
    subject: "GENERAL",
    body,
    authorId,
    occurredAt: new Date(),
    profileSlot: true,
    revisions: { create: { subject: "GENERAL", body, editorId: authorId, version: 1 } },
  };
}

// Only the old profile editor retains its former administrative write scope.
export async function updateProfileNote(
  db: TransactionClient,
  editorId: string,
  input: z.infer<typeof studentUpdateNotesInputSchema>,
) {
  const { id } = input;
  const rows = await db.$queryRaw<
    { id: string }[]
  >`SELECT id FROM "Student" WHERE id=${id}::uuid AND deleted_at IS NULL FOR UPDATE`;
  if (!rows.length) throw notFound("Aluno não encontrado.");
  await importLegacyNotes(db, id);
  const current = await db.note.findFirst({
    where: { studentId: id, profileSlot: true, subject: "GENERAL" },
    include: { attachments: { where: { deletedAt: null }, select: { fileId: true } } },
  });
  // A profile opened before import can only update the original imported note.
  const sameNote =
    input.noteId === null
      ? current?.importedFor === id
      : input.noteId === undefined || input.noteId === current?.id;
  if (input.version !== undefined && (input.version !== (current?.version ?? 0) || !sameNote))
    conflict();
  const body = input.notes ?? "";
  if (!current) {
    if (body) await db.note.create({ data: { studentId: id, ...profileNote(body, editorId) } });
    return { id };
  }
  if (current.body === body) return { id };
  const result = await db.note.updateMany({
    where: {
      id: current.id,
      version: current.version,
      profileSlot: true,
      subject: "GENERAL",
      deletedAt: null,
    },
    data: { body, version: { increment: 1 } },
  });
  if (!result.count) conflict();
  await db.noteRevision.create({
    data: {
      noteId: current.id,
      version: current.version + 1,
      subject: "GENERAL",
      body,
      editorId,
      fileIds: current.attachments.map((link) => link.fileId),
    },
  });
  return { id };
}
