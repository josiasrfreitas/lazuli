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
  .mutation(async ({ ctx, input }) => {
    // The listing decides the classes; the worker checks the same rule again when it renders.
    if (!tableExportAccess(ctx.staffUser.role, input.source).allowed)
      throw new TRPCError({ code: "FORBIDDEN" });
    const artifact = await ctx.db.generatedArtifact.create({
      data: {
        kind: "TABLE_XLSX",
        requestedById: ctx.staffUser.id,
        exportRequest: input,
        expiresAt: new Date(Date.now() + EXPORT_LIFETIME_MS),
        fileName: "Lazuli - " + input.source.listing + ".xlsx",
      },
      select: { id: true },
    });
    try {
      await dispatchTableExport(artifact.id);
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
  });

export const tableExportStatus = adminProcedure
  .input(getArtifactInputSchema)
  .query(({ ctx, input }) => exportStatus(ctx, { id: input.id, kind: "TABLE_XLSX" }));

export function downloadTableExport(ctx: Context, id: string): Promise<Response> {
  return downloadExport(ctx, { id, kind: "TABLE_XLSX" });
}
