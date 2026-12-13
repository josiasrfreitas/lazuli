import { reachesOwnOnly } from "../trpc/rbac.js";
import { z } from "@lazuli/validators";
import { router, staffProcedure } from "../trpc/init.js";
import { enqueueAssessmentFile } from "@lazuli/integrations/hatchet";
import { createServiceLogger, logDevelopmentProcess, safeError } from "@lazuli/logging";
import { authorizedFile, filesForProgress, fileView } from "./data.js";
import { badRequest } from "../trpc/errors.js";
import { loadAppointment } from "../appointments/data.js";

const PROCESSING_STALE_MS = 300_000;
const MIN_REMOVAL_REASON_LENGTH = 3;
const MAX_REMOVAL_REASON_LENGTH = 500;
const byId = z.object({ id: z.string().uuid() }).strict();
const processLogger = createServiceLogger("web");
export const assessmentFilesRouter = router({
  list: staffProcedure
    .input(z.object({ progressId: z.string().uuid() }).strict())
    .query(({ ctx, input }) =>
      filesForProgress(
        { database: ctx.db, staffUser: ctx.staffUser, now: ctx.now ?? new Date() },
        input.progressId,
      ),
    ),
  recent: staffProcedure.query(({ ctx }) =>
    ctx.db.assessmentFile.findMany({
      where: { uploadedById: ctx.staffUser.id, removedAt: null },
      select: fileView,
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  ),
  identify: staffProcedure
    .input(byId.extend({ competence: z.enum(["WRITTEN", "LISTENING"]) }))
    .mutation(async ({ ctx, input }) => {
      const row = await authorizedFile(
        { database: ctx.db, staffUser: ctx.staffUser, now: ctx.now ?? new Date() },
        input.id,
      );
      if (reachesOwnOnly(ctx.staffUser) && row.uploadedById !== ctx.staffUser.id)
        throw badRequest("Somente o autor ou a administração pode identificar este anexo.");
      if (row.competence) throw badRequest("Esta prova já está identificada. Atualize a página.");
      await ctx.db.assessmentFile.updateMany({
        where: { id: row.id, competence: null, removedAt: null },
        data: { competence: input.competence },
      });
      return { id: row.id };
    }),
  appointment: staffProcedure.input(byId).query(async ({ ctx, input }) => {
    await loadAppointment(
      { database: ctx.db, staffUser: ctx.staffUser, now: ctx.now ?? new Date() },
      input.id,
    );
    return ctx.db.assessmentFile.findMany({
      where: { appointmentId: input.id, removedAt: null },
      select: fileView,
      orderBy: { createdAt: "asc" },
    });
  }),
  retry: staffProcedure.input(byId).mutation(async ({ ctx, input }) => {
    const row = await authorizedFile(
      { database: ctx.db, staffUser: ctx.staffUser, now: ctx.now ?? new Date() },
      input.id,
    );
    if (!row.receivedAt || !row.bucket || !row.key || row.status === "REJECTED")
      throw badRequest("Selecione novamente o arquivo original para reenviar.");
    const claimedAt = ctx.now ?? new Date();
    const reset = await ctx.db.assessmentFile.updateMany({
      where: {
        id: row.id,
        removedAt: null,
        OR: [
          { status: "FAILED" },
          {
            status: { in: ["RECEIVED", "PROCESSING"] },
            updatedAt: { lt: new Date((ctx.now ?? new Date()).getTime() - PROCESSING_STALE_MS) },
          },
        ],
      },
      data: { status: "RECEIVED", failureCode: null, updatedAt: claimedAt },
    });
    if (!reset.count)
      throw badRequest("O arquivo já está em processamento ou foi concluído. Atualize a fila.");
    const enqueueStarted = performance.now();
    try {
      await enqueueAssessmentFile({ fileId: row.id });
      logDevelopmentProcess(processLogger, {
        requestId: ctx.requestId,
        userId: ctx.staffUser.id,
        resource: "assessmentFiles.retry",
        operation: "API",
        step: "Assessment file reprocessing queued",
        durationMs: Math.round(performance.now() - enqueueStarted),
      });
    } catch (error) {
      await ctx.db.assessmentFile.updateMany({
        where: { id: row.id, status: "RECEIVED", updatedAt: claimedAt, removedAt: null },
        data: { status: "FAILED", failureCode: "DISPATCH" },
      });
      processLogger.warn(
        {
          request_id: ctx.requestId,
          user_id: ctx.staffUser.id,
          resource: "assessmentFiles.retry",
          operation: "API",
          duration_ms: Math.round(performance.now() - enqueueStarted),
          ...safeError(error),
        },
        "Assessment file marked for retry, but queue submission failed",
      );
      throw badRequest(
        "Não foi possível iniciar o processamento. O arquivo foi preservado; tente novamente.",
      );
    }
    return { id: row.id };
  }),
  remove: staffProcedure
    .input(
      byId.extend({
        reason: z.string().trim().min(MIN_REMOVAL_REASON_LENGTH).max(MAX_REMOVAL_REASON_LENGTH),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const row = await authorizedFile(
        { database: ctx.db, staffUser: ctx.staffUser, now: ctx.now ?? new Date() },
        input.id,
      );
      if (reachesOwnOnly(ctx.staffUser) && row.uploadedById !== ctx.staffUser.id)
        throw badRequest("Somente o autor ou a administração pode retirar este anexo.");
      await ctx.db.assessmentFile.update({
        where: { id: row.id },
        data: {
          status: "REMOVED",
          removedAt: ctx.now ?? new Date(),
          removedById: ctx.staffUser.id,
          removalReason: input.reason,
        },
      });
      return { id: row.id };
    }),
});
