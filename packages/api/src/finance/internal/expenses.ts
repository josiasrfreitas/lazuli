import { changeExpenseRecurrence } from "./change-expense-recurrence.js";
import { createHash, randomUUID } from "node:crypto";
import { lockCreationCommand } from "../../creation-command.js";
import { expenseInstallments, monthlyExpenseOccurrences } from "@lazuli/domain";
import { TRPCError } from "@trpc/server";
import { attachSupplierProof, type SupplierProofUpload } from "./supplier-payment-proofs.js";
import {
  reverseSupplierPayment,
  recordSupplierPayment,
  supplierPaymentHistory,
} from "./supplier-payments.js";
import { listExpenses, listPayables, expenseFilterOptions } from "./expense-lists.js";
import type {
  ChangeExpenseRecurrence,
  SupplierPaymentInput,
  SupplierPaymentReversalInput,
  ExpenseInput,
  ExpenseListInput,
  PayableListInput,
  ExpenseFilterOptionsInput,
} from "@lazuli/validators";
import { toDateOnly, type FinanceDatabase } from "./shared.js";

export type ExpenseOperations = {
  attachSupplierProof(input: SupplierProofUpload): Promise<void>;
  supplierProof(
    paymentId: string,
  ): Promise<{ key: string; bucket: string; contentType: string; fileName: string } | null>;
  reverseSupplierPayment(input: SupplierPaymentReversalInput, now: Date): Promise<{ id: string }>;
  recordSupplierPayment(input: SupplierPaymentInput): Promise<{ id: string }>;
  supplierPaymentHistory(installmentId: string): ReturnType<typeof supplierPaymentHistory>;
  suppliers(): Promise<{ name: string }[]>;
  changeExpenseRecurrence(input: ChangeExpenseRecurrence): Promise<void>;
  createExpense(input: ExpenseInput): Promise<{ id: string }>;
  expenses(input: ExpenseListInput): ReturnType<typeof listExpenses>;
  payables(input: PayableListInput): ReturnType<typeof listPayables>;
  expenseFilterOptions(input: ExpenseFilterOptionsInput): ReturnType<typeof expenseFilterOptions>;
};

export function expenseOperations(db: FinanceDatabase, staffUserId: string): ExpenseOperations {
  return {
    attachSupplierProof: (input) =>
      attachSupplierProof(db, { ...input, uploadedById: staffUserId }),
    supplierProof: (paymentId) =>
      db.supplierPaymentProof.findFirst({
        where: { paymentId, payment: { deletedAt: null } },
        select: { key: true, bucket: true, contentType: true, fileName: true },
      }),
    reverseSupplierPayment: (input, now) =>
      reverseSupplierPayment(db, { ...input, author: staffUserId, now }),
    recordSupplierPayment: (input) => recordSupplierPayment(db, { ...input, author: staffUserId }),
    supplierPaymentHistory: (id) => supplierPaymentHistory(db, id),
    suppliers: () => db.supplier.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
    changeExpenseRecurrence: (input) => changeExpenseRecurrence(db, input),
    createExpense: (input) => createExpense(db, { staffUserId, input }),
    expenses: (input) => listExpenses(db, input),
    payables: (input) => listPayables(db, input),
    expenseFilterOptions: (input) => expenseFilterOptions(db, input),
  };
}

type Purchase = { staffUserId: string; input: ExpenseInput };

async function createExpense(
  db: FinanceDatabase,
  { staffUserId, input }: Purchase,
): Promise<{ id: string }> {
  // The command UUID is also the expense ID. The fingerprint survives changes to catalog data.
  let commandFingerprint: string | null = null;
  if (input.commandId) {
    await lockCreationCommand(db, input.commandId);
    commandFingerprint = createHash("sha256")
      .update(
        JSON.stringify([
          input.supplierName,
          input.reasonId,
          input.reasonText,
          input.amountCents,
          input.competence,
          input.dueDate,
          input.installmentCount,
          input.cashPaidOn,
          ...(input.recurrence ? [input.recurrence.startsOn, input.recurrence.endsOn] : []),
        ]),
      )
      .digest("hex");
    const previous = await db.expense.findUnique({
      where: { id: input.commandId },
      select: { id: true, commandFingerprint: true, createdById: true },
    });
    if (previous) {
      if (
        previous.createdById !== staffUserId ||
        previous.commandFingerprint !== commandFingerprint
      )
        throw new TRPCError({
          code: "CONFLICT",
          message: "Esta confirmação já foi usada com outros dados.",
        });
      return { id: previous.id };
    }
  }
  const expense = await insertExpense(db, { staffUserId, input, commandFingerprint });
  if (input.cashPaidOn) {
    await recordSupplierPayment(db, {
      author: staffUserId,
      paymentId: randomUUID(),
      paidOn: input.cashPaidOn,
      method: "CASH",
      allocations: expense.installments.map(({ id, amountCents }) => ({
        installmentId: id,
        amountCents,
      })),
    });
  }
  return { id: expense.id };
}

async function insertExpense(
  db: FinanceDatabase,
  { staffUserId, input, commandFingerprint }: Purchase & { commandFingerprint: string | null },
): Promise<{ id: string; installments: { id: string; amountCents: number }[] }> {
  let reasonText = input.reasonText;
  if (input.reasonId) {
    const reason = await db.expenseReason.findUnique({
      where: { id: input.reasonId },
      select: { name: true },
    });
    reasonText = reason?.name;
  }
  if (!reasonText) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Selecione um motivo disponível." });
  }
  const supplier = await db.supplier.upsert({
    where: { name: input.supplierName },
    create: { name: input.supplierName },
    update: { deletedAt: null },
    select: { id: true },
  });
  const { recurrence } = input;
  const installments = recurrence
    ? monthlyExpenseOccurrences({ ...input, recurrence }).map((row) => ({
        occurrenceCompetence: toDateOnly(row.competence),
        dueDate: toDateOnly(row.dueDate),
        amountCents: row.amountCents,
      }))
    : expenseInstallments(input).map(({ amountCents, dueDate }) => ({
        dueDate: toDateOnly(dueDate),
        amountCents,
      }));
  return db.expense.create({
    data: {
      ...(input.commandId && { id: input.commandId, commandFingerprint }),
      supplierId: supplier.id,
      reasonText,
      reasonId: input.reasonId ?? null,
      createdById: staffUserId,
      competence: toDateOnly(input.competence + "-01"),
      amountCents: input.amountCents,
      ...(recurrence && {
        recurrenceStartsOn: toDateOnly(recurrence.startsOn),
        recurrenceEndsOn: recurrence.endsOn ? toDateOnly(recurrence.endsOn) : null,
        firstRecurringDueDate: toDateOnly(input.dueDate),
      }),
      installments: { createMany: { data: installments } },
    },
    select: { id: true, installments: { select: { id: true, amountCents: true } } },
  });
}
