import {
  payerOpenChargesInputSchema,
  revertStudentLedgerInputSchema,
  saveStudentLedgerInputSchema,
  studentLedgerInputSchema,
  type StudentLedger,
} from "@lazuli/validators";
import { activityTransaction } from "../activity/record.js";
import { studentSubject } from "../activity/subjects.js";
import { capabilityProcedure } from "../trpc/init.js";
import { finance } from "./index.js";

const SAVE_TIMEOUT_MS = 30_000;
const contracts = capabilityProcedure("contracts-receivables");

/** Carries the answer of a preview out of the transaction it undoes. */
class Previewed extends Error {
  constructor(readonly ledger: StudentLedger) {
    super("Preview finished");
  }
}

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
  /** The receipt is corrected or removed for real and then rolled back, so nothing is saved. */
  previewStudentLedger: contracts
    .input(saveStudentLedgerInputSchema)
    .query(async ({ ctx, input }): Promise<StudentLedger> => {
      try {
        return await ctx.db.$transaction(
          async (tx) => {
            throw new Previewed(
              await finance(tx, ctx.staffUser.id).previewStudentLedger(input, {
                actorName: ctx.staffUser.name,
                now: ctx.now ?? new Date(),
              }),
            );
          },
          { timeout: SAVE_TIMEOUT_MS },
        );
      } catch (error) {
        if (error instanceof Previewed) return error.ledger;
        throw error;
      }
    }),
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
