import { TRPCError } from "@trpc/server";
import type { Prisma } from "@lazuli/db";
import { getStorage } from "@lazuli/storage";
import {
  type ArtifactKind,
  deriveArtifactStatus,
  getArtifactInputSchema,
} from "@lazuli/validators";
import { storedArtifactAccess } from "./reports/artifact-access.js";
import type { Context, StaffUser } from "./trpc/context.js";
import { isAdministrator } from "./trpc/rbac.js";

type ExportKind = "TABLE_XLSX" | "CONTRACT_PREVIEW_PDF" | "CONTRACT_PREVIEW_DOCX";
type ExportTarget = { id: string; kind: ExportKind };
const FORBIDDEN = 403;
const NOT_FOUND = 404;

type PrivateFile = {
  kind: ArtifactKind;
  storageBucket: string | null;
  storageObject: string | null;
  fileName: string | null;
  exportRequest: Prisma.JsonValue;
  startedAt: Date | null;
  completedAt: Date | null;
  failedAt: Date | null;
};

function privateExport(
  ctx: Pick<Context, "db" | "now">,
  { id, kind, requestedById }: ExportTarget & { requestedById: string },
): Promise<PrivateFile | null> {
  return ctx.db.generatedArtifact.findFirst({
    where: {
      id,
      kind: kind === "TABLE_XLSX" ? { in: ["TABLE_XLSX", "CATALOG_XLSX"] } : kind,
      ...(kind === "TABLE_XLSX" ? {} : { student: { deletedAt: null } }),
      requestedById,
      deletedAt: null,
      expiresAt: { gt: ctx.now ?? new Date() },
    },
    select: {
      kind: true,
      startedAt: true,
      completedAt: true,
      failedAt: true,
      storageBucket: true,
      storageObject: true,
      fileName: true,
      exportRequest: true,
    },
  });
}

function hasFile(
  row: PrivateFile,
): row is PrivateFile & { storageBucket: string; storageObject: string; fileName: string } {
  return Boolean(
    row.completedAt && !row.failedAt && row.storageBucket && row.storageObject && row.fileName,
  );
}

export async function exportStatus(
  ctx: Pick<Context, "db" | "now"> & { staffUser: StaffUser },
  target: ExportTarget,
): Promise<ReturnType<typeof deriveArtifactStatus>> {
  const row = await privateExport(ctx, { ...target, requestedById: ctx.staffUser.id });
  if (!row) throw new TRPCError({ code: "NOT_FOUND" });
  const status = deriveArtifactStatus(row);
  if (status === "ready") {
    if (!hasFile(row)) throw new TRPCError({ code: "NOT_FOUND" });
    if (!storedArtifactAccess(ctx.staffUser.role, row)) throw new TRPCError({ code: "FORBIDDEN" });
  }
  return status;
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
  const row = await privateExport(ctx, { ...target, requestedById: staffUser.id });
  if (!row || !hasFile(row)) return new Response(null, { status: NOT_FOUND });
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
