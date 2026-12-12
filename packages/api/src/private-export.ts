import { TRPCError } from "@trpc/server";
import { getStorage } from "@lazuli/storage";
import { deriveArtifactStatus, getArtifactInputSchema } from "@lazuli/validators";
import type { Context } from "./trpc/context.js";

type ExportKind = "TABLE_XLSX" | "CONTRACT_PREVIEW_PDF" | "CONTRACT_PREVIEW_DOCX";
type ExportTarget = { id: string; kind: ExportKind };
const FORBIDDEN = 403;
const NOT_FOUND = 404;

export async function exportStatus(
  ctx: Pick<Context, "db" | "now"> & { staffUser: { id: string } },
  { id, kind }: ExportTarget,
): Promise<ReturnType<typeof deriveArtifactStatus>> {
  const row = await ctx.db.generatedArtifact.findFirst({
    where: {
      id,
      kind,
      ...(kind === "TABLE_XLSX"
        ? {}
        : { student: { deletedAt: null }, expiresAt: { gt: ctx.now ?? new Date() } }),
      requestedById: ctx.staffUser.id,
      deletedAt: null,
    },
    select: { startedAt: true, completedAt: true, failedAt: true },
  });
  if (!row) throw new TRPCError({ code: "NOT_FOUND" });
  return deriveArtifactStatus(row);
}

function administratorId(ctx: Context): string | null {
  const user = ctx.staffUser;
  return user && (user.role === "ADMIN" || user.role === "SYSTEM_ADMIN") ? user.id : null;
}

function downloadable(
  ctx: Context,
  { id, kind, requestedById }: ExportTarget & { requestedById: string },
): Promise<{
  storageBucket: string | null;
  storageObject: string | null;
  fileName: string | null;
} | null> {
  return ctx.db.generatedArtifact.findFirst({
    where: {
      id,
      kind,
      ...(kind === "TABLE_XLSX" ? {} : { student: { deletedAt: null } }),
      requestedById,
      deletedAt: null,
      expiresAt: { gt: ctx.now ?? new Date() },
      completedAt: { not: null },
      failedAt: null,
    },
    select: { storageBucket: true, storageObject: true, fileName: true },
  });
}

export async function downloadExport(ctx: Context, target: ExportTarget): Promise<Response> {
  const requestedById = administratorId(ctx);
  if (!requestedById) return new Response(null, { status: FORBIDDEN });
  if (!getArtifactInputSchema.safeParse({ id: target.id }).success)
    return new Response(null, { status: NOT_FOUND });
  const row = await downloadable(ctx, { ...target, requestedById });
  if (!row?.storageBucket || !row.storageObject || !row.fileName)
    return new Response(null, { status: NOT_FOUND });
  const file = await getStorage().read({ bucket: row.storageBucket, key: row.storageObject });
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "Content-Type": file.contentType,
      "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(row.fileName),
      "Cache-Control": "private, no-store",
    },
  });
}
