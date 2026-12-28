import {
  financeStudentSummaryInputSchema,
  financialTreatmentConfirmSchema,
  financialTreatmentInstallmentsSchema,
  financialTreatmentPreviewSchema,
  financialTreatmentUndoOptionsSchema,
  financialTreatmentUndoSchema,
} from "@lazuli/validators";
import { activityTransaction } from "../activity/record.js";
import { installmentSubject } from "../activity/subjects.js";
import { capabilityProcedure } from "../trpc/init.js";
import { finance } from "./index.js";

const AGREEMENT_TRANSACTION_TIMEOUT_MS = 30_000;
const contractsProcedure = capabilityProcedure("contracts-receivables");

/** Negotiating overdue installments: list, history, preview and confirmation. */
export const treatmentProcedures = {
  treatmentInstallments: contractsProcedure
    .input(financialTreatmentInstallmentsSchema)
    .query(({ ctx, input }) =>
      ctx.db.$transaction(
        (transaction) =>
          finance(transaction, ctx.staffUser.id).treatmentInstallments(
            input,
            ctx.now ?? new Date(),
          ),
        { isolationLevel: "RepeatableRead" },
      ),
    ),
  treatmentHistory: contractsProcedure
    .input(financeStudentSummaryInputSchema)
    .query(({ ctx, input }) => finance(ctx.db, ctx.staffUser.id).treatmentHistory(input.studentId)),
  previewTreatment: contractsProcedure
    .input(financialTreatmentPreviewSchema)
    .query(({ ctx, input }) =>
      ctx.db.$transaction(
        (transaction) =>
          finance(transaction, ctx.staffUser.id).previewTreatment(input, ctx.now ?? new Date()),
        { isolationLevel: "RepeatableRead" },
      ),
    ),
  confirmTreatment: contractsProcedure
    .input(financialTreatmentConfirmSchema)
    .mutation(({ ctx, input }) =>
      ctx.db.$transaction(
        (transaction) =>
          finance(transaction, ctx.staffUser.id).confirmTreatment(input, {
            actorName: ctx.staffUser.name,
            now: ctx.now ?? new Date(),
          }),
        { timeout: AGREEMENT_TRANSACTION_TIMEOUT_MS },
      ),
    ),
  treatmentUndoOptions: contractsProcedure
    .input(financialTreatmentUndoOptionsSchema)
    .query(({ ctx, input }) =>
      finance(ctx.db, ctx.staffUser.id).treatmentUndoOptions(input.installmentId),
    ),
  undoTreatment: contractsProcedure.input(financialTreatmentUndoSchema).mutation(({ ctx, input }) =>
    activityTransaction(ctx, {
      action: "finance.undoTreatment",
      work: (transaction) =>
        finance(transaction, ctx.staffUser.id).undoTreatment(input, {
          actorName: ctx.staffUser.name,
          now: ctx.now ?? new Date(),
        }),
      describe: async ({ installmentId, undone }, transaction) =>
        undone
          ? {
              subject: await installmentSubject(transaction, installmentId),
              description: input.reason,
              deduplicationKey: `finance.undoTreatment:${input.agreementId}`,
            }
          : null,
      options: { timeout: AGREEMENT_TRANSACTION_TIMEOUT_MS },
    }),
  ),
};
