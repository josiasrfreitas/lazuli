import { saoPauloDateOnly } from "@lazuli/domain";
import { civilDateSchema } from "@lazuli/validators";
import { saveSignature } from "./internal/signature.js";
import { upcoming } from "./internal/upcoming.js";
import { moneySeries } from "./internal/money-series.js";
import { TRPCError } from "@trpc/server";
import { assertCapability } from "../trpc/rbac.js";
import { activityMoney } from "../activity/format.js";
import { payerSubject, orderSubject, installmentSubject } from "../activity/subjects.js";
import { activityTransaction } from "../activity/record.js";
import { createServiceLogger, logDevelopmentProcess } from "@lazuli/logging";
import {
  supplierPaymentReversalSchema,
  supplierPaymentSchema,
  changeExpenseRecurrenceSchema,
  expenseInputSchema,
  expenseListSchema,
  payableListSchema,
  expenseFilterOptionsSchema,
  expenseReasonSearchSchema,
  createExpenseReasonSchema,
  contractClosingsInputSchema,
  monthRange,
  z,
  contractTerminationPreviewSchema,
  contractTerminationConfirmSchema,
  contractRenegotiationPreviewSchema,
  contractRenegotiationConfirmSchema,
  paymentPreviewSchema,
  paymentOperationSchema,
  type PaymentOperationInput,
  financeAddInstallmentAdjustmentInputSchema,
  financeBatchReconcileInputSchema,
  financeCreateOrderInputSchema,
  financeInstallmentsInputSchema,
  financeStudentSummaryInputSchema,
  financeInstallmentsOutputSchema,
  financeRegisterPaymentInputSchema,
  financeReversePaymentInputSchema,
  financeCreatePaymentMethodInputSchema,
  financeSettingsInputSchema,
  financeUpdateOrderInputSchema,
  financeWaiveInstallmentInputSchema,
  payerCreateProcedureInputSchema,
  createMonthlyContractInputSchema,
  addContractMaterialInputSchema,
  listContractsInputSchema,
  contractPartySearchInputSchema,
} from "@lazuli/validators";

import { adminProcedure, capabilityProcedure, router, systemAdminProcedure } from "../trpc/init.js";
import {
  requestContractPreviewDocx,
  contractPreviewDocxStatus,
  requestContractPreviewPdf,
  contractPreviewPdfStatus,
} from "./contract-preview-pdf.js";
import { finance } from "./index.js";
import { installmentPayments, studentPayments } from "./payment-proofs.js";
import { createPaymentMethod } from "./payment-methods.js";
import { treatmentProcedures } from "./treatment-procedures.js";
import { renewalTerms } from "./internal/renewal.js";

const AGREEMENT_TRANSACTION_TIMEOUT_MS = 30_000;
const INSTALLMENTS_TRANSACTION_TIMEOUT_MS = 15_000;
/** Ten years of monthly receivables is far beyond any material plan. */
const MAX_PLANNED_MATERIAL_LINES = 120;
const CREATE_ORDER_ACTION = "finance.createOrder";
const processLogger = createServiceLogger("web");
const expensesProcedure = capabilityProcedure("expenses");
const ONE_YEAR = 12;
const TWO_YEARS = 24;
const screenExpenses = expensesProcedure.use(({ ctx, next }) => {
  if ((ctx.staffUser.client ?? "app") !== "app") throw new TRPCError({ code: "FORBIDDEN" });
  return next();
});
const screenComparison = screenExpenses.use(({ ctx, next }) => {
  assertCapability(ctx.staffUser, "revenue-totals");
  return next();
});
const contractsProcedure = capabilityProcedure("contracts-receivables");
const totalsProcedure = capabilityProcedure("revenue-totals");

export const financeRouter = router({
  requestContractPreviewDocx,
  contractPreviewDocxStatus,
  requestContractPreviewPdf,
  contractPreviewPdfStatus,
  expenseReasons: expensesProcedure
    .input(expenseReasonSearchSchema)
    .query(({ ctx, input }) => finance(ctx.db, ctx.staffUser.id).expenseReasons(input.query)),
  createExpenseReason: expensesProcedure
    .input(createExpenseReasonSchema)
    .mutation(({ ctx, input }) => finance(ctx.db, ctx.staffUser.id).createExpenseReason(input)),
  suppliers: expensesProcedure.query(({ ctx }) => finance(ctx.db, ctx.staffUser.id).suppliers()),
  expenseFilterOptions: expensesProcedure
    .input(expenseFilterOptionsSchema)
    .query(({ ctx, input }) => finance(ctx.db, ctx.staffUser.id).expenseFilterOptions(input)),
  upcoming: screenComparison.query(({ ctx }) => upcoming(ctx.db, ctx.now ?? new Date())),
  moneySeries: screenComparison
    .input(z.object({ months: z.union([z.literal(ONE_YEAR), z.literal(TWO_YEARS)]) }))
    .query(({ ctx, input }) =>
      moneySeries(ctx.db, { now: ctx.now ?? new Date(), months: input.months }),
    ),
  expenseMonths: screenExpenses.input(contractClosingsInputSchema).query(({ ctx, input }) =>
    ctx.db.$transaction(
      (tx) =>
        finance(tx, ctx.staffUser.id).expenseMonths({
          year: input.year,
          now: ctx.now ?? new Date(),
        }),
      { isolationLevel: "RepeatableRead" },
    ),
  ),
  expenseCategories: screenExpenses
    .input(monthRange)
    .query(({ ctx, input }) => finance(ctx.db, ctx.staffUser.id).expenseCategories(input)),
  payablesPosition: screenExpenses.query(({ ctx }) =>
    finance(ctx.db, ctx.staffUser.id).payablesPosition(ctx.now ?? new Date()),
  ),
  largestExpenses: screenExpenses
    .input(monthRange)
    .query(({ ctx, input }) => finance(ctx.db, ctx.staffUser.id).largestExpenses(input)),
  expenseRevenue: screenComparison.input(contractClosingsInputSchema).query(({ ctx, input }) =>
    ctx.db.$transaction(
      (tx) =>
        finance(tx, ctx.staffUser.id).expenseRevenue({
          year: input.year,
          now: ctx.now ?? new Date(),
        }),
      { isolationLevel: "RepeatableRead" },
    ),
  ),
  expenses: expensesProcedure.input(expenseListSchema).query(({ ctx, input }) =>
    ctx.db.$transaction((tx) => finance(tx, ctx.staffUser.id).expenses(input), {
      isolationLevel: "RepeatableRead",
    }),
  ),
  payables: expensesProcedure.input(payableListSchema).query(({ ctx, input }) =>
    ctx.db.$transaction((tx) => finance(tx, ctx.staffUser.id).payables(input), {
      isolationLevel: "RepeatableRead",
    }),
  ),
  supplierPaymentHistory: expensesProcedure
    .input(z.object({ installmentId: z.string().uuid() }).strict())
    .query(({ ctx, input }) =>
      finance(ctx.db, ctx.staffUser.id).supplierPaymentHistory(input.installmentId),
    ),
  reverseSupplierPayment: expensesProcedure
    .input(supplierPaymentReversalSchema)
    .mutation(({ ctx, input }) =>
      ctx.db.$transaction(
        (tx) => finance(tx, ctx.staffUser.id).reverseSupplierPayment(input, ctx.now ?? new Date()),
        {
          isolationLevel: "ReadCommitted",
        },
      ),
    ),
  recordSupplierPayment: expensesProcedure.input(supplierPaymentSchema).mutation(({ ctx, input }) =>
    ctx.db.$transaction((tx) => finance(tx, ctx.staffUser.id).recordSupplierPayment(input), {
      isolationLevel: "ReadCommitted",
    }),
  ),
  changeExpenseRecurrence: expensesProcedure
    .input(changeExpenseRecurrenceSchema)
    .mutation(({ ctx, input }) =>
      ctx.db.$transaction((tx) => finance(tx, ctx.staffUser.id).changeExpenseRecurrence(input), {
        isolationLevel: "ReadCommitted",
      }),
    ),
  createExpense: expensesProcedure.input(expenseInputSchema).mutation(({ ctx, input }) =>
    ctx.db.$transaction((tx) => finance(tx, ctx.staffUser.id).createExpense(input), {
      isolationLevel: "ReadCommitted",
    }),
  ),
  contractInstallments: contractsProcedure
    .input(z.object({ orderId: z.string().uuid() }).strict())
    .query(({ ctx, input }) =>
      ctx.db.$transaction(
        (transaction) =>
          finance(transaction, ctx.staffUser.id).contractInstallments({
            ...input,
            now: ctx.now ?? new Date(),
          }),
        { isolationLevel: "RepeatableRead", timeout: INSTALLMENTS_TRANSACTION_TIMEOUT_MS },
      ),
    ),
  paymentReversalOptions: contractsProcedure
    .input(z.object({ paymentEntryId: z.string().uuid() }))
    .query(({ ctx, input }) =>
      finance(ctx.db, ctx.staffUser.id).paymentReversalOptions(input.paymentEntryId),
    ),
  installmentPayments: contractsProcedure
    .input(z.object({ installmentId: z.string().uuid() }))
    .query(({ ctx, input }) => installmentPayments(ctx, input.installmentId)),
  studentPayments: contractsProcedure
    .input(
      z.object({
        studentId: z.string().uuid(),
        cursor: z.string().uuid().optional(),
        withProofs: z.boolean().optional(),
      }),
    )
    .query(({ ctx, input }) => studentPayments(ctx, input)),
  paymentMethods: adminProcedure.query(({ ctx }) =>
    ctx.db.paymentMethod.findMany({
      where: { active: true, deletedAt: null },
      select: { id: true, code: true, name: true, allowsExternalInstallments: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    }),
  ),
  createPaymentMethod: adminProcedure
    .input(financeCreatePaymentMethodInputSchema)
    .mutation(async ({ ctx, input }) => {
      const result = await activityTransaction(ctx, {
        action: "finance.createPaymentMethod",
        work: (tx) => createPaymentMethod(tx, input.name),
        describe: ({ method, outcome }) =>
          outcome === "existing"
            ? null
            : {
                subject: { type: "school", name: "Formas de pagamento" },
                description: `${method.name} ${outcome === "created" ? "cadastrada" : "reativada"}.`,
              },
      });
      const { active: _active, ...method } = result.method;
      return method;
    }),
  renegotiationOptions: contractsProcedure
    .input(contractTerminationPreviewSchema)
    .query(({ ctx, input }) =>
      ctx.db.$transaction(
        (tx) =>
          finance(tx, ctx.staffUser.id).renegotiationOptions(
            input.contractId,
            ctx.now ?? new Date(),
          ),
        { isolationLevel: "RepeatableRead" },
      ),
    ),
  previewRenegotiation: contractsProcedure
    .input(contractRenegotiationPreviewSchema)
    .query(({ ctx, input }) =>
      ctx.db.$transaction(
        (tx) => finance(tx, ctx.staffUser.id).previewRenegotiation(input, ctx.now ?? new Date()),
        {
          isolationLevel: "RepeatableRead",
        },
      ),
    ),
  confirmRenegotiation: contractsProcedure
    .input(contractRenegotiationConfirmSchema)
    .mutation(({ ctx, input }) =>
      activityTransaction(ctx, {
        action: "finance.renegotiateContract",
        work: (tx) =>
          finance(tx, ctx.staffUser.id).confirmRenegotiation(input, {
            actorName: ctx.staffUser.name,
            now: ctx.now ?? new Date(),
          }),
        describe: async (result, db) => {
          const contract = await db.contract.findUniqueOrThrow({
            where: { id: result.contractId },
            include: { student: true },
          });
          return {
            subject: { type: "contract", id: result.contractId, name: contract.student.fullName },
            description: `${result.count} parcela(s) renegociada(s). Redução: ${activityMoney(result.reductionCents)}. ${input.reason}`,
            deduplicationKey: `finance.renegotiateContract:${input.commandId}`,
          };
        },
        options: { timeout: AGREEMENT_TRANSACTION_TIMEOUT_MS },
      }),
    ),
  setContractSignature: contractsProcedure
    .input(
      z.object({
        contractId: z.string().uuid(),
        version: z.number().int().nonnegative(),
        signedOn: civilDateSchema.nullable(),
      }),
    )
    .mutation(({ ctx, input }) => {
      const { signedOn, contractId } = input;
      if (signedOn && signedOn > saoPauloDateOnly(ctx.now ?? new Date()))
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "A assinatura não pode ter data futura.",
        });
      return activityTransaction(ctx, {
        action: signedOn ? "finance.recordSignature" : "finance.undoSignature",
        work: (db) => saveSignature(db, { ...input, actorId: ctx.staffUser.id }),
        describe: async (_signature, db) => {
          const contract = await db.contract.findUniqueOrThrow({
            where: { id: contractId },
            select: { student: { select: { fullName: true } } },
          });
          return {
            subject: { type: "contract", id: contractId, name: contract.student.fullName },
            description: signedOn?.split("-").toReversed().join("/"),
          };
        },
      });
    }),
  renewalTerms: contractsProcedure
    .input(z.object({ contractId: z.string().uuid() }))
    .query(({ ctx, input }) =>
      renewalTerms(ctx.db, { contractId: input.contractId, now: ctx.now ?? new Date() }),
    ),
  previewTermination: contractsProcedure
    .input(contractTerminationPreviewSchema)
    .query(({ ctx, input }) =>
      ctx.db.$transaction(
        (tx) =>
          finance(tx, ctx.staffUser.id).previewTermination(input.contractId, ctx.now ?? new Date()),
        { isolationLevel: "RepeatableRead" },
      ),
    ),
  confirmTermination: contractsProcedure
    .input(contractTerminationConfirmSchema)
    .mutation(({ ctx, input }) =>
      activityTransaction(ctx, {
        action: "finance.terminateContract",
        work: (tx) =>
          finance(tx, ctx.staffUser.id).confirmTermination(input, ctx.now ?? new Date()),
        describe: async (result, db) => {
          const student = await db.student.findUniqueOrThrow({
            where: { id: result.studentId },
            select: { fullName: true },
          });
          return {
            subject: {
              type: "contract",
              id: result.contractId,
              name: student.fullName,
            },
            description: `Multa negociada: ${input.feePct}%. Encargos mantidos: ${activityMoney(input.retainedChargesCents)}. ${input.enrollmentIds.length} matrícula(s) encerrada(s). ${input.reason}`,
            deduplicationKey: `finance.terminateContract:${input.commandId}`,
          };
        },
        options: { timeout: 30_000 },
      }),
    ),
  ...treatmentProcedures,
  studentMaterials: contractsProcedure
    .input(financeStudentSummaryInputSchema)
    .query(({ ctx, input }) =>
      finance(ctx.db, ctx.staffUser.id).studentMaterials({
        studentId: input.studentId,
        now: ctx.now ?? new Date(),
      }),
    ),
  studentBooks: contractsProcedure.input(financeStudentSummaryInputSchema).query(({ ctx, input }) =>
    ctx.db.$transaction(
      (transaction) =>
        finance(transaction, ctx.staffUser.id).studentBooks({
          studentId: input.studentId,
          now: ctx.now ?? new Date(),
        }),
      { isolationLevel: "RepeatableRead" },
    ),
  ),
  studentSummary: contractsProcedure
    .input(financeStudentSummaryInputSchema)
    .query(({ ctx, input }) =>
      ctx.db.$transaction(
        (transaction) =>
          finance(transaction, ctx.staffUser.id).studentSummary({
            studentId: input.studentId,
            now: ctx.now ?? new Date(),
          }),
        { isolationLevel: "RepeatableRead" },
      ),
    ),
  analytics: totalsProcedure.input(contractClosingsInputSchema).query(({ ctx, input }) =>
    ctx.db.$transaction(
      (transaction) =>
        finance(transaction, ctx.staffUser.id).analytics({
          year: input.year,
          now: ctx.now ?? new Date(),
        }),
      { isolationLevel: "RepeatableRead" },
    ),
  ),
  contractClosings: totalsProcedure
    .input(contractClosingsInputSchema)
    .query(({ ctx, input }) =>
      finance(ctx.db, ctx.staffUser.id).contractClosings(input.year, ctx.now ?? new Date()),
    ),
  previewPayments: contractsProcedure
    .input(paymentPreviewSchema)
    .query(({ ctx, input }) =>
      ctx.db.$transaction(
        (tx) => finance(tx, ctx.staffUser.id).previewPayments(input, ctx.now ?? new Date()),
        { isolationLevel: "RepeatableRead" },
      ),
    ),
  confirmPayments: contractsProcedure.input(paymentOperationSchema).mutation(({ ctx, input }) =>
    activityTransaction(ctx, {
      action: "finance.confirmPayments",
      work: (tx) => finance(tx, ctx.staffUser.id).confirmPayments(input, ctx.now ?? new Date()),
      describe: async (result, database) => ({
        subject:
          result.length === 1
            ? await payerSubject(database, result[0]!.payerId)
            : { type: "receivable", name: `${result.length} recebimentos` },
        description: `Total recebido: ${activityMoney(result.reduce((sum, row) => sum + row.amountCents, 0))}.${manualChargesDescription(input)}`,
        deduplicationKey: `finance.confirmPayments:${input.operationId}`,
      }),
    }),
  ),
  readMaterialPrice: adminProcedure.query(({ ctx }) =>
    finance(ctx.db, ctx.staffUser.id).readMaterialPrice(),
  ),
  readSettings: systemAdminProcedure.query(({ ctx }) =>
    finance(ctx.db, ctx.staffUser.id).readSettings(),
  ),
  saveSettings: systemAdminProcedure.input(financeSettingsInputSchema).mutation(({ ctx, input }) =>
    activityTransaction(ctx, {
      action: "finance.saveSettings",
      work: (tx) => finance(tx, ctx.staffUser.id).saveSettings(input),
      describe: () => ({ subject: { type: "school", name: "Condições financeiras da escola" } }),
    }),
  ),
  createPayer: contractsProcedure
    .input(payerCreateProcedureInputSchema)
    .mutation(({ ctx, input }) =>
      activityTransaction(ctx, {
        action: "finance.createPayer",
        work: (tx) => finance(tx, ctx.staffUser.id).createPayer(input),
        describe: (result) => ({
          subject: { type: "payer", id: result.id, name: result.name },
          deduplicationKey: `finance.createPayer:${result.id}`,
        }),
      }),
    ),
  createMonthlyContract: contractsProcedure
    .input(createMonthlyContractInputSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        return await activityTransaction(ctx, {
          action: "finance.createMonthlyContract",
          work: (tx) => finance(tx, ctx.staffUser.id).createMonthlyContract(input),
          describe: (result) => ({
            subject: { type: "contract", id: result.id, name: result.student.fullName },
            deduplicationKey: `finance.contract:${result.id}`,
          }),
        });
      } catch (error) {
        // A concurrent retry can lose the unique-key race after the first command commits.
        const original = await finance(ctx.db, ctx.staffUser.id).findCommandResult(input);
        if (original) return original;
        throw error;
      }
    }),
  readContract: contractsProcedure
    .input(z.object({ contractId: z.string().uuid() }))
    .query(({ ctx, input }) =>
      finance(ctx.db, ctx.staffUser.id).readContract(input.contractId, ctx.now ?? new Date()),
    ),
  contractMaterialOptions: adminProcedure.query(({ ctx }) =>
    finance(ctx.db, ctx.staffUser.id).contractMaterialOptions(),
  ),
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
          for (const line of input) orders.push(await service.addContractMaterial(line));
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
        work: (tx) => finance(tx, ctx.staffUser.id).addContractMaterial(input),
        describe: async (result, database) => ({
          subject: await orderSubject(database, result.orderId),
          description: input.material.receivedMethod
            ? "Pagamento de material registrado."
            : "Aquisição de material vinculada ao contrato.",
          deduplicationKey: `finance.createOrder:${result.orderId}`,
        }),
      }),
    ),
  listContracts: contractsProcedure
    .input(listContractsInputSchema)
    .query(({ ctx, input }) =>
      finance(ctx.db, ctx.staffUser.id).listContracts({ ...input, now: ctx.now ?? new Date() }),
    ),
  searchContractParties: contractsProcedure
    .input(contractPartySearchInputSchema)
    .query(async ({ ctx, input }) => {
      const started = performance.now();
      const result = await finance(ctx.db, ctx.staffUser.id).searchContractParties(input.query);
      logDevelopmentProcess(processLogger, {
        requestId: ctx.requestId,
        userId: ctx.staffUser.id,
        resource: "finance.searchContractParties",
        operation: "DB",
        step: "Matching students and payers found",
        durationMs: Math.round(performance.now() - started),
        facts: { students: result.students.length, payers: result.payers.length },
      });
      return result;
    }),
  readContractOffer: adminProcedure.query(({ ctx }) =>
    finance(ctx.db, ctx.staffUser.id).readContractOffer(),
  ),
  createOrder: contractsProcedure.input(financeCreateOrderInputSchema).mutation(({ ctx, input }) =>
    activityTransaction(ctx, {
      action: CREATE_ORDER_ACTION,
      work: (tx) => finance(tx, ctx.staffUser.id).createOrder(input),
      describe: async (result, database) => ({
        subject: await orderSubject(database, result.order.id),
        description: `Valor: ${activityMoney(result.order.principalAmountCents)}.`,
        deduplicationKey: `finance.createOrder:${result.order.id}`,
      }),
    }),
  ),
  updateOrder: contractsProcedure.input(financeUpdateOrderInputSchema).mutation(({ ctx, input }) =>
    activityTransaction(ctx, {
      action: "finance.updateOrder",
      work: (tx) => finance(tx, ctx.staffUser.id).updateOrder(input),
      describe: async (result, database) => ({
        subject: await orderSubject(database, result.order.id),
        description: `Valor: ${activityMoney(result.order.principalAmountCents)}.`,
      }),
    }),
  ),
  registerPayment: contractsProcedure
    .input(financeRegisterPaymentInputSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        return await activityTransaction(ctx, {
          action: "finance.registerPayment",
          work: (tx) => finance(tx, ctx.staffUser.id).registerPayment(input),
          describe: async (result, database) => ({
            subject: await payerSubject(database, result.paymentEntry.payerId),
            description: `Valor recebido: ${activityMoney(result.paymentEntry.amountCents)}.`,
            deduplicationKey: `finance.registerPayment:${result.paymentEntry.id}`,
          }),
        });
      } catch (error) {
        // A concurrent submission may commit the same command first.
        const original = await finance(ctx.db, ctx.staffUser.id).findPaymentCommand(input);
        if (original) return original;
        throw error;
      }
    }),
  reversePayment: contractsProcedure
    .input(financeReversePaymentInputSchema)
    .mutation(({ ctx, input }) =>
      activityTransaction(ctx, {
        action: input.kind === "CANCELLATION" ? "finance.cancelPayment" : "finance.refundPayment",
        work: (tx) => finance(tx, ctx.staffUser.id).reversePayment(input, ctx.now ?? new Date()),
        describe: async (result, database) => {
          const payment = await database.paymentEntry.findUniqueOrThrow({
            where: { id: input.paymentEntryId },
            select: { payerId: true },
          });
          return {
            subject: await payerSubject(database, payment.payerId),
            description: `${input.kind === "CANCELLATION" ? "Recebimento cancelado" : "Valor estornado"}: ${activityMoney(result.amountCents)}${input.reason ? `. ${input.reason}` : "."}`,
            deduplicationKey: `finance.reversePayment:${result.id}`,
          };
        },
      }),
    ),
  batchReconcile: contractsProcedure
    .input(financeBatchReconcileInputSchema)
    .mutation(({ ctx, input }) =>
      activityTransaction(ctx, {
        action: "finance.batchReconcile",
        work: (tx) => finance(tx, ctx.staffUser.id).batchReconcile(input),
        describe: (result) =>
          result.paymentEntries.length === 0
            ? null
            : {
                subject: { type: "receivable", name: "Conciliação de pagamentos" },
                description: `${result.paymentEntries.length} recebimentos registrados.`,
                deduplicationKey: `finance.batchReconcile:${result.paymentEntries
                  .map((row) => row.id)
                  .toSorted()
                  .join(",")}`,
              },
      }),
    ),
  waiveInstallment: contractsProcedure
    .input(financeWaiveInstallmentInputSchema)
    .mutation(({ ctx, input }) =>
      activityTransaction(ctx, {
        action: "finance.waiveInstallment",
        work: (tx) => finance(tx, ctx.staffUser.id).waiveInstallment(input),
        describe: async (_result, database) => ({
          subject: await installmentSubject(database, input.installmentId),
          description: input.reason,
        }),
      }),
    ),
  addInstallmentAdjustment: contractsProcedure
    .input(financeAddInstallmentAdjustmentInputSchema)
    .mutation(({ ctx, input }) =>
      activityTransaction(ctx, {
        action: "finance.addInstallmentAdjustment",
        work: (tx) => finance(tx, ctx.staffUser.id).addInstallmentAdjustment(input),
        describe: async (_result, database) => ({
          subject: await installmentSubject(database, input.installmentId),
          description: `Ajuste: ${activityMoney(input.amountCents)}. ${input.reason ?? ""}`,
        }),
      }),
    ),
  receivablesSnapshot: totalsProcedure.query(({ ctx }) =>
    finance(ctx.db, ctx.staffUser.id).receivablesSnapshot(ctx.now ?? new Date()),
  ),
  overdueList: contractsProcedure.query(({ ctx }) =>
    finance(ctx.db, ctx.staffUser.id).overdueList(ctx.now ?? new Date()),
  ),
  installments: contractsProcedure
    .input(financeInstallmentsInputSchema)
    .output(financeInstallmentsOutputSchema)
    .query(({ ctx, input }) => {
      const now = ctx.now ?? new Date();
      return ctx.db.$transaction(
        (transaction) => finance(transaction, ctx.staffUser.id).installments(input, now),
        { isolationLevel: "RepeatableRead", timeout: INSTALLMENTS_TRANSACTION_TIMEOUT_MS },
      );
    }),
});

/** Fine and interest typed at the counter, so the activity says what was charged beyond the bill. */
function manualChargesDescription(input: PaymentOperationInput): string {
  const charges = input.receipts.flatMap((receipt) =>
    receipt.allocations.flatMap((row) => (row.charges ? [row.charges] : [])),
  );
  const lateFee = charges.reduce((sum, row) => sum + (row.lateFeeCents ?? 0), 0);
  const interest = charges.reduce((sum, row) => sum + (row.interestCents ?? 0), 0);
  const ratesOnly = charges.flatMap((row) =>
    row.interestCents === undefined && row.interestPct ? [`${row.interestPct}%`] : [],
  );
  return [
    lateFee > 0 ? ` Multa: ${activityMoney(lateFee)}.` : "",
    interest > 0 ? ` Juros: ${activityMoney(interest)}.` : "",
    ratesOnly.length > 0 ? ` Juros: ${ratesOnly.join(", ")}.` : "",
  ].join("");
}
