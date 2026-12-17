import type { TransactionClient } from "@lazuli/db";
import { getStorage } from "@lazuli/storage";
import { TRPCError } from "@trpc/server";
import { z } from "@lazuli/validators";
import { allowedSubjects } from "@lazuli/auth/capabilities";
import type { Context } from "../trpc/context.js";
import { claimFiles, restoreFiles, trashFiles, upload } from "../files/store.js";
import { notFound } from "../trpc/errors.js";
import { visibleNotes } from "./scope.js";

export async function syncFiles(
  db: TransactionClient,
  noteId: string,
  uploaderId: string,
  ids: string[] | undefined,
  now: Date,
) {
  const links = await db.noteAttachment.findMany({
    where: { noteId, deletedAt: {} },
    select: { fileId: true, deletedAt: true },
  });
  const active = links.filter((link) => !link.deletedAt).map((link) => link.fileId);
  if (!ids) return active;
  const added = ids.filter((id) => !links.some((link) => link.fileId === id));
  const restore = ids.filter((id) => links.some((link) => link.fileId === id && link.deletedAt));
  const removed = active.filter((id) => !ids.includes(id));
  if (added.length) {
    await claimFiles(db, added, uploaderId, now);
    await db.noteAttachment.createMany({ data: added.map((fileId) => ({ fileId, noteId })) });
  }
  if (restore.length) {
    await restoreFiles(db, restore, now);
    await db.noteAttachment.updateMany({
      where: { noteId, fileId: { in: restore } },
      data: { deletedAt: null },
    });
  }
  if (removed.length) {
    await trashFiles(db, removed, now);
    await db.noteAttachment.updateMany({
      where: { noteId, fileId: { in: removed } },
      data: { deletedAt: now },
    });
  }
  return ids;
}
const headers = { "Cache-Control": "private, no-store" };
function actor(ctx: Context) {
  if (!ctx.staffUser) throw new TRPCError({ code: "UNAUTHORIZED" });
  if (
    (ctx.client ?? "app") !== "app" ||
    (ctx.staffUser.client ?? "app") !== "app" ||
    !allowedSubjects(ctx.staffUser.role).length
  )
    throw notFound("Arquivo indisponível.");
  return ctx.staffUser;
}
function failure(error: unknown) {
  const code = error instanceof TRPCError ? error.code : null;
  const status =
    code === "UNAUTHORIZED"
      ? 401
      : code === "NOT_FOUND"
        ? 404
        : code === "FORBIDDEN"
          ? 403
          : code === "BAD_REQUEST"
            ? 400
            : 500;
  return Response.json(
    {
      message:
        status === 400 && error instanceof TRPCError ? error.message : "Arquivo indisponível.",
    },
    { status, headers },
  );
}
export async function receiveNoteFile(ctx: Context, request: Request) {
  try {
    return Response.json(await upload(ctx.db, actor(ctx).id, request), { headers });
  } catch (error) {
    return failure(error);
  }
}
export async function authorizedAttachment(ctx: Context, id: string) {
  const user = actor(ctx);
  if (!z.string().uuid().safeParse(id).success) throw notFound("Arquivo indisponível.");
  const row = await ctx.db.noteAttachment.findFirst({
    where: { fileId: id, note: visibleNotes(user), file: { state: "ATTACHED", deletedAt: null } },
    select: { file: { select: { bucket: true, key: true, fileName: true, contentType: true } } },
  });
  if (!row) throw notFound("Arquivo indisponível.");
  return row.file;
}
/** The formats a browser shows without running anything: what else is stored is always downloaded. */
const PREVIEWED = new Set(["application/pdf", "image/jpeg", "image/png"]);
export async function downloadNoteFile(ctx: Context, id: string, request: Request) {
  try {
    const row = await authorizedAttachment(ctx, id);
    const preview =
      new URL(request.url).searchParams.get("previa") === "1" && PREVIEWED.has(row.contentType);
    const file = await getStorage().read({ bucket: row.bucket, key: row.key });
    return new Response(Buffer.from(file.bytes), {
      headers: {
        ...headers,
        "Content-Type": row.contentType,
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": `${preview ? "inline" : "attachment"}; filename="anexo"; filename*=UTF-8''${encodeURIComponent(row.fileName)}`,
      },
    });
  } catch (error) {
    return failure(error);
  }
}
