import { TRPCError } from "@trpc/server";
import type { Prisma } from "@lazuli/db";
import { getStorage } from "@lazuli/storage";
import {
  type ArtifactKind,
  deriveArtifactStatus,
  getArtifactInputSchema,
} from "@lazuli/validators";
import { storedArtifactAccess } from "./reports/artifact-access.js";
import type { Context } from "./trpc/context.js";
import { isAdministrator } from "./trpc/rbac.js";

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
      kind: kind === "TABLE_XLSX" ? { in: ["TABLE_XLSX", "CATALOG_XLSX"] } : kind,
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

function downloadable(
  ctx: Context,
  { id, kind, requestedById }: ExportTarget & { requestedById: string },
): Promise<{
  kind: ArtifactKind;
  storageBucket: string | null;
  storageObject: string | null;
  fileName: string | null;
  exportRequest: Prisma.JsonValue | null;
} | null> {
  return ctx.db.generatedArtifact.findFirst({
    where: {
      id,
      kind: kind === "TABLE_XLSX" ? { in: ["TABLE_XLSX", "CATALOG_XLSX"] } : kind,
      ...(kind === "TABLE_XLSX" ? {} : { student: { deletedAt: null } }),
      requestedById,
      deletedAt: null,
      expiresAt: { gt: ctx.now ?? new Date() },
      completedAt: { not: null },
      failedAt: null,
    },
    select: {
      kind: true,
      storageBucket: true,
      storageObject: true,
      fileName: true,
      exportRequest: true,
    },
  });
}

function isApp(ctx: Context): boolean {
  return (ctx.client ?? "app") === "app";
}

export async function downloadExport(ctx: Context, target: ExportTarget): Promise<Response> {
  const staffUser = ctx.staffUser;
  if (!staffUser || !isAdministrator(staffUser) || !isApp(ctx))
    return new Response(null, { status: FORBIDDEN });
  if (!getArtifactInputSchema.safeParse({ id: target.id }).success)
    return new Response(null, { status: NOT_FOUND });
  const row = await downloadable(ctx, { ...target, requestedById: staffUser.id });
  if (!row?.storageBucket || !row.storageObject || !row.fileName)
    return new Response(null, { status: NOT_FOUND });
  if (!storedArtifactAccess(staffUser.role, row)) return new Response(null, { status: FORBIDDEN });
  const file = await getStorage().read({ bucket: row.storageBucket, key: row.storageObject });
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "Content-Type": file.contentType,
      "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(row.fileName),
      "Cache-Control": "private, no-store",
    },
  });
}
