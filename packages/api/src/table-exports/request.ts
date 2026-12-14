import { SPREADSHEET_TIMEOUT_MS } from "@lazuli/job-contracts";
import { catalogSession } from "../catalog/client.js";
import { planExport } from "../catalog/export.js";
import { catalogExportSchema, type CatalogExportRequest } from "../catalog/spec.js";
import type { TableExportRequest } from "@lazuli/validators";
import { TRPCError } from "@trpc/server";
import { dispatchTableExport } from "@lazuli/integrations/hatchet";
import { downloadExport, exportStatus } from "../private-export.js";
import { getArtifactInputSchema, tableExportSchema } from "@lazuli/validators";
import type { Context } from "../trpc/context.js";
import { adminProcedure } from "../trpc/init.js";
import { tableExportAccess } from "../reports/artifact-access.js";

const MILLISECONDS_PER_DAY = 86_400_000;
const EXPORT_LIFETIME_MS = MILLISECONDS_PER_DAY;

export const requestTableExport = adminProcedure
  .input(tableExportSchema)
  .mutation(({ ctx, input }) => {
    // The listing decides the classes; the worker checks the same rule again when it renders.
    if (!tableExportAccess(ctx.staffUser.role, input.source).allowed)
      throw new TRPCError({ code: "FORBIDDEN" });
    return enqueue(ctx, {
      kind: "TABLE_XLSX",
      exportRequest: input,
      fileName: "Lazuli - " + input.source.listing + ".xlsx",
    });
  });

export const requestCatalogExport = adminProcedure
  .input(catalogExportSchema)
  .mutation(({ ctx, input }) => {
    const plan = planExport(catalogSession(ctx, "app"), input);
    if (plan.status === "denied") throw new TRPCError({ code: "FORBIDDEN" });
    if (plan.status === "invalid")
      throw new TRPCError({ code: "BAD_REQUEST", message: plan.message });
    return enqueue(ctx, {
      kind: "CATALOG_XLSX",
      exportRequest: input,
      fileName: "Lazuli - " + plan.item.title + ".xlsx",
    });
  });

async function enqueue(
  ctx: Context & { staffUser: { id: string } },
  request: { fileName: string } & (
    | { kind: "TABLE_XLSX"; exportRequest: TableExportRequest }
    | { kind: "CATALOG_XLSX"; exportRequest: CatalogExportRequest }
  ),
): Promise<{ id: string }> {
  const requestedById = ctx.staffUser.id;
  const artifact = await ctx.db.$transaction(
    async (transaction) => {
      // Serialize both kinds for this person. A second connection waits until
      // the first insertion is visible, before checking the same slot.
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"spreadsheet:" + requestedById}, 0))`;
      const now = new Date();
      const pending = {
        requestedById,
        kind: { in: ["TABLE_XLSX" as const, "CATALOG_XLSX" as const] },
        deletedAt: null,
        completedAt: null,
        failedAt: null,
        expiresAt: { gt: now },
      };
      // Release abandoned slots even when Hatchet never redelivers the job.
      const cutoff = new Date(now.getTime() - SPREADSHEET_TIMEOUT_MS);
      await transaction.generatedArtifact.updateMany({
        where: {
          ...pending,
          OR: [{ startedAt: null, requestedAt: { lte: cutoff } }, { startedAt: { lte: cutoff } }],
        },
        data: { failedAt: now, errorCode: "EXPORT_INTERRUPTED" },
      });
      if (await transaction.generatedArtifact.findFirst({ where: pending, select: { id: true } }))
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: "Aguarde a conclusão da planilha em andamento.",
        });
      return transaction.generatedArtifact.create({
        data: {
          ...request,
          requestedById,
          expiresAt: new Date(now.getTime() + EXPORT_LIFETIME_MS),
        },
        select: { id: true },
      });
    },
    { isolationLevel: "ReadCommitted" },
  );
  try {
    await (ctx.dispatchSpreadsheet ?? dispatchTableExport)(artifact.id);
  } catch {
    await ctx.db.generatedArtifact.updateMany({
      where: { id: artifact.id, startedAt: null },
      data: { failedAt: new Date(), errorCode: "DISPATCH_FAILED" },
    });
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message: "Não foi possível iniciar a exportação.",
    });
  }
  return artifact;
}

export const tableExportStatus = adminProcedure
  .input(getArtifactInputSchema)
  .query(({ ctx, input }) => exportStatus(ctx, { id: input.id, kind: "TABLE_XLSX" }));

export function downloadTableExport(ctx: Context, id: string): Promise<Response> {
  return downloadExport(ctx, { id, kind: "TABLE_XLSX" });
}
