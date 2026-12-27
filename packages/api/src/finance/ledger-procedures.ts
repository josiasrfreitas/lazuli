import { studentLedgerInputSchema } from "@lazuli/validators";
import { capabilityProcedure } from "../trpc/init.js";
import { finance } from "./index.js";

const contracts = capabilityProcedure("contracts-receivables");

export const ledgerProcedures = {
  /** One statement, so every part is of the same moment without a transaction. */
  studentLedger: contracts.input(studentLedgerInputSchema).query(({ ctx, input }) =>
    finance(ctx.db, ctx.staffUser.id).studentLedger({
      studentId: input.studentId,
      now: ctx.now ?? new Date(),
    }),
  ),
};
