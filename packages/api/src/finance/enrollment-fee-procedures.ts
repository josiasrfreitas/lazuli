import { contractEnrollmentFeeInputSchema } from "@lazuli/validators";
import { activityMoney } from "../activity/format.js";
import { activityTransaction } from "../activity/record.js";
import { capabilityProcedure } from "../trpc/init.js";
import { finance } from "./index.js";
import type { EnrollmentFeeChange } from "./internal/contract-enrollment-fee.js";

type Fee = NonNullable<EnrollmentFeeChange["after"]>;

function feeText({ amountCents, dueDate }: Fee): string {
  return `${activityMoney(amountCents)}, vencimento em ${dueDate.split("-").toReversed().join("/")}`;
}

function describeChange(
  { before, after }: EnrollmentFeeChange,
  reason: string | undefined,
): string {
  const text = [
    ...(before ? [`Antes: ${feeText(before)}.`] : []),
    after ? `Agora: ${feeText(after)}.` : "Taxa removida.",
    ...(reason ? [reason] : []),
  ];
  return text.join(" ");
}

/** The enrollment fee of an existing contract: add, change the amount or date, remove. */
export const enrollmentFeeProcedures = {
  setContractEnrollmentFee: capabilityProcedure("contracts-receivables")
    .input(contractEnrollmentFeeInputSchema)
    .mutation(({ ctx, input }) =>
      activityTransaction(ctx, {
        action: "finance.setContractEnrollmentFee",
        work: (tx) =>
          finance(tx, ctx.staffUser.id).setContractEnrollmentFee(input, ctx.now ?? new Date()),
        describe: async (result, database) => {
          if (result.change === "UNCHANGED") return null;
          const { student } = await database.contract.findUniqueOrThrow({
            where: { id: result.contractId },
            select: { student: { select: { fullName: true } } },
          });
          return {
            subject: { type: "contract", id: result.contractId, name: student.fullName },
            description: describeChange(result, input.reason),
          };
        },
      }),
    ),
};
