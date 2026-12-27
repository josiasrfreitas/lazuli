import {
  payerOpenChargesInputSchema,
  revertStudentLedgerInputSchema,
  saveStudentLedgerInputSchema,
  studentLedgerInputSchema,
} from "@lazuli/validators";
import { activityTransaction } from "../activity/record.js";
import { studentSubject } from "../activity/subjects.js";
import { capabilityProcedure } from "../trpc/init.js";
import { finance } from "./index.js";

const SAVE_TIMEOUT_MS = 30_000;
const contracts = capabilityProcedure("contracts-receivables");

export const ledgerProcedures = {
  /** The facts and the timelines of their prices are of the same moment. */
  studentLedger: contracts.input(studentLedgerInputSchema).query(({ ctx, input }) =>
    ctx.db.$transaction(
      (tx) =>
        finance(tx, ctx.staffUser.id).studentLedger({
          studentId: input.studentId,
          now: ctx.now ?? new Date(),
        }),
      { isolationLevel: "RepeatableRead" },
    ),
  ),
  payerOpenCharges: contracts
    .input(payerOpenChargesInputSchema)
    .query(({ ctx, input }) =>
      finance(ctx.db, ctx.staffUser.id).payerOpenCharges({ ...input, now: ctx.now ?? new Date() }),
    ),
  saveStudentLedger: contracts.input(saveStudentLedgerInputSchema).mutation(({ ctx, input }) =>
    activityTransaction(ctx, {
      action: "finance.saveStudentLedger",
      work: (tx) =>
        finance(tx, ctx.staffUser.id).saveStudentLedger(input, {
          actorName: ctx.staffUser.name,
          now: ctx.now ?? new Date(),
        }),
      describe: async (_result, database) => ({
        subject: await studentSubject(database, input.studentId),
        description: input.text,
        deduplicationKey: `finance.saveStudentLedger:${input.commandId}`,
      }),
      options: { timeout: SAVE_TIMEOUT_MS },
    }),
  ),
  revertStudentLedger: contracts.input(revertStudentLedgerInputSchema).mutation(({ ctx, input }) =>
    activityTransaction(ctx, {
      action: "finance.revertStudentLedger",
      work: (tx) =>
        finance(tx, ctx.staffUser.id).revertStudentLedger(input, {
          actorName: ctx.staffUser.name,
          now: ctx.now ?? new Date(),
        }),
      describe: async (result, database) => {
        const change = result.changes.find(({ id }) => id === input.changeId);
        const verb = change?.undone ? "Desfeito" : "Refeito";
        return {
          subject: await studentSubject(database, input.studentId),
          description: `${verb}: ${change?.text ?? ""}`,
          deduplicationKey: `finance.revertStudentLedger:${input.commandId}`,
        };
      },
      options: { timeout: SAVE_TIMEOUT_MS },
    }),
  ),
};
