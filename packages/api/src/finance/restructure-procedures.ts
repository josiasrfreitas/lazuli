import {
  z,
  contractRestructureConfirmSchema,
  contractRestructurePreviewSchema,
} from "@lazuli/validators";
import { activityTransaction } from "../activity/record.js";
import { capabilityProcedure } from "../trpc/init.js";
import { finance } from "./index.js";

const contracts = capabilityProcedure("contracts-receivables");
const TIMEOUT_MS = 30_000;
const RESTRUCTURE_ACTION = "finance.restructureContract";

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
        describe: async ({ contractId }, database) => {
          const { student } = await database.contract.findUniqueOrThrow({
            where: { id: contractId },
            select: { student: { select: { fullName: true } } },
          });
          return {
            subject: { type: "contract", id: contractId, name: student.fullName },
            description: input.reason,
            // Retried confirmations keep the same key even if the activity title has changed.
            deduplicationKey: `${RESTRUCTURE_ACTION}:${input.commandId}`,
          };
        },
        options: { timeout: TIMEOUT_MS },
      }),
    ),
};
