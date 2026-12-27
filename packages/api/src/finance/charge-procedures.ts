import type { TransactionClient } from "@lazuli/db";
import {
  financeCancelChargeInputSchema,
  financeCreateOrderInputSchema,
  financeUpdateOrderInputSchema,
} from "@lazuli/validators";
import { activityMoney } from "../activity/format.js";
import { activityTransaction } from "../activity/record.js";
import { orderSubject } from "../activity/subjects.js";
import { capabilityProcedure } from "../trpc/init.js";
import { finance } from "./index.js";
import type { ChargeTerms } from "./internal/charge-changes.js";
import type { OrderScheduleResult } from "./internal/orders.js";
import { toDateOnlyString } from "./internal/shared.js";

const contractsProcedure = capabilityProcedure("contracts-receivables");

const kindNames: Record<OrderScheduleResult["order"]["kind"], string> = {
  TUITION: "mensalidade",
  ENROLLMENT_FEE: "taxa de matrícula",
  MATERIAL: "material",
  OTHER: "outra",
};

function dateText(value: string): string {
  return value.split("-").toReversed().join("/");
}

function termsText(terms: ChargeTerms): string {
  return [
    `Valor: ${activityMoney(terms.principalAmountCents)}.`,
    terms.installmentCount > 1
      ? `${terms.installmentCount} parcelas, primeiro vencimento: ${dateText(terms.firstDueDate)}.`
      : `Vencimento: ${dateText(terms.firstDueDate)}.`,
    ...(terms.description ? [`Descrição: ${terms.description}.`] : []),
  ].join(" ");
}

function currentTerms({ order, installments }: OrderScheduleResult): ChargeTerms {
  return {
    principalAmountCents: order.principalAmountCents,
    installmentCount: installments.length,
    firstDueDate: toDateOnlyString(installments[0]!.dueDate),
    description: order.description,
  };
}

async function contractText(
  database: TransactionClient,
  contractId: string | null,
): Promise<string> {
  if (!contractId) return "Sem contrato.";
  const { startsOn, endsOn } = await database.contract.findUniqueOrThrow({
    where: { id: contractId },
    select: { startsOn: true, endsOn: true },
  });
  if (!startsOn || !endsOn) return "Com contrato, sem vigência definida.";
  return `Contrato: ${dateText(toDateOnlyString(startsOn))} a ${dateText(toDateOnlyString(endsOn))}.`;
}

/** Charges posted on their own, with or without a contract: create, correct, remove. */
export const chargeProcedures = {
  createOrder: contractsProcedure.input(financeCreateOrderInputSchema).mutation(({ ctx, input }) =>
    activityTransaction(ctx, {
      action: "finance.createOrder",
      work: (tx) => finance(tx, ctx.staffUser.id).createOrder(input),
      describe: async (result, database) => ({
        subject: await orderSubject(database, result.order.id),
        description: [
          `Tipo: ${kindNames[result.order.kind]}.`,
          termsText(currentTerms(result)),
          await contractText(database, result.order.contractId),
        ].join(" "),
        deduplicationKey: `finance.createOrder:${result.order.id}`,
      }),
    }),
  ),
  updateOrder: contractsProcedure.input(financeUpdateOrderInputSchema).mutation(({ ctx, input }) =>
    activityTransaction(ctx, {
      action: "finance.updateOrder",
      work: (tx) => finance(tx, ctx.staffUser.id).updateOrder(input),
      describe: async (result, database) =>
        result.previous && {
          subject: await orderSubject(database, result.order.id),
          description: `Antes: ${termsText(result.previous)} Agora: ${termsText(currentTerms(result))}`,
        },
    }),
  ),
  cancelCharge: contractsProcedure
    .input(financeCancelChargeInputSchema)
    .mutation(({ ctx, input }) =>
      activityTransaction(ctx, {
        action: "finance.cancelCharge",
        work: (tx) => finance(tx, ctx.staffUser.id).cancelCharge(input, ctx.now ?? new Date()),
        describe: async (result, database) => ({
          subject: await orderSubject(database, result.orderId),
          description: input.reason,
          deduplicationKey: `finance.cancelCharge:${input.commandId}`,
        }),
      }),
    ),
};
