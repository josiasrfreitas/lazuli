import {
  addContractMaterialInputSchema,
  type AddContractMaterialInput,
  financeCancelMaterialOrderInputSchema,
  financeRemovePlannedBookInputSchema,
  z,
} from "@lazuli/validators";
import { orderSubject } from "../activity/subjects.js";
import { activityTransaction } from "../activity/record.js";
import { capabilityProcedure } from "../trpc/init.js";
import { finance } from "./index.js";

const MAX_PLANNED_MATERIAL_LINES = 120;
const CREATE_ORDER_ACTION = "finance.createOrder";
const contractsProcedure = capabilityProcedure("contracts-receivables");

/** Books inside a contract: plan several, add one, cancel one, drop one never charged. */
function saleDescription(
  { material }: AddContractMaterialInput,
  contractId: string | null,
): string {
  if (material.receivedMethod) return "Pagamento de material registrado.";
  return contractId
    ? "Aquisição de material vinculada ao contrato."
    : "Venda de livro sem contrato.";
}

export const contractMaterialProcedures = {
  planContractMaterials: contractsProcedure
    .input(
      z
        .array(addContractMaterialInputSchema)
        .min(1)
        .max(MAX_PLANNED_MATERIAL_LINES)
        .refine(
          (rows) =>
            rows.every(
              (row) =>
                row.contractId !== undefined &&
                row.contractId === rows[0]?.contractId &&
                row.material.schedule &&
                !row.material.receivedMethod,
            ),
          "Confira os recebíveis do contrato.",
        ),
    )
    .mutation(({ ctx, input }) =>
      activityTransaction(ctx, {
        action: CREATE_ORDER_ACTION,
        work: async (tx) => {
          const service = finance(tx, ctx.staffUser.id);
          const orders = [];
          for (const line of input)
            orders.push(await service.addContractMaterial(line, ctx.now ?? new Date()));
          return orders;
        },
        describe: async (orders, database) => ({
          subject: await orderSubject(database, orders[0]!.orderId),
          description: "Planejamento de cobrança de material registrado.",
          deduplicationKey: `finance.createOrder:${orders[0]!.orderId}`,
        }),
      }),
    ),
  addContractMaterial: contractsProcedure
    .input(addContractMaterialInputSchema)
    .mutation(({ ctx, input }) =>
      activityTransaction(ctx, {
        action: input.material.receivedMethod ? "finance.registerPayment" : CREATE_ORDER_ACTION,
        work: (tx) =>
          finance(tx, ctx.staffUser.id).addContractMaterial(input, ctx.now ?? new Date()),
        describe: async (result, database) => ({
          subject: await orderSubject(database, result.orderId),
          description: saleDescription(input, result.contractId),
          deduplicationKey: `finance.createOrder:${result.orderId}`,
        }),
      }),
    ),
  cancelMaterialOrder: contractsProcedure
    .input(financeCancelMaterialOrderInputSchema)
    .mutation(({ ctx, input }) =>
      activityTransaction(ctx, {
        action: "finance.cancelMaterialOrder",
        work: (tx) =>
          finance(tx, ctx.staffUser.id).cancelMaterialOrder(input, ctx.now ?? new Date()),
        describe: async (result, database) => ({
          subject: await orderSubject(database, result.orderId),
          description: input.reason,
          deduplicationKey: `finance.cancelMaterialOrder:${input.commandId}`,
        }),
      }),
    ),
  removePlannedBook: contractsProcedure
    .input(financeRemovePlannedBookInputSchema)
    .mutation(({ ctx, input }) =>
      activityTransaction(ctx, {
        action: "finance.removePlannedBook",
        work: (tx) => finance(tx, ctx.staffUser.id).removePlannedBook(input),
        describe: async (result, database) => {
          const { student } = await database.contract.findUniqueOrThrow({
            where: { id: result.contractId },
            select: { student: { select: { fullName: true } } },
          });
          return {
            subject: { type: "contract", id: result.contractId, name: student.fullName },
            description: `${result.stageName ?? "Livro a definir"}: ${input.reason}`,
            deduplicationKey: `finance.removePlannedBook:${input.commandId}`,
          };
        },
      }),
    ),
};
