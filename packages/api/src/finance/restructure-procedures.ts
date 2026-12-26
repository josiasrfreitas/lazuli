import {
  z,
  contractRestructureConfirmSchema,
  contractRestructurePreviewSchema,
  contractRestructureUndoSchema,
} from "@lazuli/validators";
import type { TransactionClient } from "@lazuli/db";
import { activityTransaction, type ActivityDetails } from "../activity/record.js";
import { capabilityProcedure } from "../trpc/init.js";
import { finance } from "./index.js";

const contracts = capabilityProcedure("contracts-receivables");
const TIMEOUT_MS = 30_000;
const RESTRUCTURE_ACTION = "finance.restructureContract";
const UNDO_ACTION = "finance.undoContractRestructure";

const snapshotSchema = z.object({ changes: z.string().optional() });

/** The recorded reason, unless it already is the list of changes, and every date and amount. */
async function describeRestructure(
  database: TransactionClient,
  input: { result: { restructureId: string }; deduplicationKey: string },
): Promise<ActivityDetails> {
  const { reason, snapshot, contract } = await database.contractRestructure.findUniqueOrThrow({
    where: { id: input.result.restructureId },
    select: {
      reason: true,
      snapshot: true,
      contract: { select: { id: true, student: { select: { fullName: true } } } },
    },
  });
  const changes = snapshotSchema.safeParse(snapshot).data?.changes;
  return {
    subject: { type: "contract", id: contract.id, name: contract.student.fullName },
    description: changes && changes !== reason ? `${reason} · ${changes}` : reason,
    deduplicationKey: input.deduplicationKey,
  };
}

export const restructureProcedures = {
  contractTerms: contracts
    .input(z.object({ contractId: z.string().uuid() }).strict())
    .query(({ ctx, input }) => finance(ctx.db, ctx.staffUser.id).contractTerms(input.contractId)),
  contractRestructureSchedule: contracts
    .input(z.object({ contractId: z.string().uuid() }).strict())
    .query(({ ctx, input }) =>
      finance(ctx.db, ctx.staffUser.id).contractRestructureSchedule(
        input.contractId,
        ctx.now ?? new Date(),
      ),
    ),
  previewContractRestructure: contracts
    .input(contractRestructurePreviewSchema)
    .query(({ ctx, input }) =>
      ctx.db.$transaction(
        (database) =>
          finance(database, ctx.staffUser.id).previewContractRestructure({
            values: input,
            now: ctx.now ?? new Date(),
          }),
        { isolationLevel: "RepeatableRead", timeout: TIMEOUT_MS },
      ),
    ),
  confirmContractRestructure: contracts
    .input(contractRestructureConfirmSchema)
    .mutation(({ ctx, input }) =>
      activityTransaction(ctx, {
        action:
          !input.extendEndsOn &&
          input.operations.every((operation) => operation.type === "SET_TERMS")
            ? "finance.changeContractTerms"
            : RESTRUCTURE_ACTION,
        work: (database) =>
          finance(database, ctx.staffUser.id).confirmContractRestructure({
            values: input,
            actorName: ctx.staffUser.name,
            now: ctx.now ?? new Date(),
          }),
        describe: (result, database) =>
          describeRestructure(database, {
            result,
            // Retried confirmations keep the same key even if the activity title has changed.
            deduplicationKey: `${RESTRUCTURE_ACTION}:${input.commandId}`,
          }),
        options: { timeout: TIMEOUT_MS },
      }),
    ),
  contractRestructureHistory: contracts
    .input(z.object({ contractId: z.string().uuid() }).strict())
    .query(({ ctx, input }) =>
      finance(ctx.db, ctx.staffUser.id).contractRestructureHistory(input.contractId),
    ),
  undoContractRestructure: contracts
    .input(contractRestructureUndoSchema)
    .mutation(({ ctx, input }) =>
      activityTransaction(ctx, {
        action: UNDO_ACTION,
        work: (database) =>
          finance(database, ctx.staffUser.id).undoContractRestructure({
            values: input,
            actorName: ctx.staffUser.name,
            now: ctx.now ?? new Date(),
          }),
        describe: (result, database) =>
          describeRestructure(database, {
            result,
            deduplicationKey: `${UNDO_ACTION}:${input.commandId}`,
          }),
        options: { timeout: TIMEOUT_MS },
      }),
    ),
};
