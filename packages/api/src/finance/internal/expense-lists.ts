import type { Prisma } from "@lazuli/db";
import type {
  ExpenseFilterOptionsInput,
  ExpenseListInput,
  PayableListInput,
} from "@lazuli/validators";
import { toDateOnly, toDateOnlyString, type FinanceDatabase } from "./shared.js";

const OPTION_LIMIT = 20;

export async function expenseFilterOptions(db: FinanceDatabase, input: ExpenseFilterOptionsInput) {
  const match = { contains: input.query, mode: "insensitive" } as const;
  const take = OPTION_LIMIT + 1;
  const names =
    input.field === "supplier"
      ? (
          await db.supplier.findMany({
            where: { name: match, expenses: { some: { deletedAt: null } } },
            select: { name: true },
            orderBy: { name: "asc" },
            take,
          })
        ).map((row) => row.name)
      : (
          await db.expense.groupBy({
            by: ["reasonText"],
            where: { reasonText: match },
            orderBy: { reasonText: "asc" },
            take,
          })
        ).map((row) => row.reasonText);
  return { names: names.slice(0, OPTION_LIMIT), hasMore: names.length > OPTION_LIMIT };
}

function expenseWhere({
  supplier,
  reason,
}: Pick<ExpenseListInput, "supplier" | "reason">): Prisma.ExpenseWhereInput {
  return {
    deletedAt: null,
    ...(supplier && { supplier: { name: supplier } }),
    ...(reason && { reasonText: reason }),
  };
}

function pagination(
  total: number,
  { page, pageSize }: Pick<ExpenseListInput, "page" | "pageSize">,
) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  return { pageCount, pageSize, total, page: Math.min(page, pageCount) };
}

const expenseOrder: Record<ExpenseListInput["sort"], Prisma.ExpenseOrderByWithRelationInput> = {
  recentes: { createdAt: "desc" },
  antigas: { createdAt: "asc" },
  fornecedor: { supplier: { name: "asc" } },
  competencia: { competence: "asc" },
};

const purchaseFields = {
  supplier: { select: { name: true } },
  reasonText: true,
  competence: true,
} as const;

export async function listExpenses(db: FinanceDatabase, input: ExpenseListInput) {
  const where = expenseWhere(input);
  const result = pagination(await db.expense.count({ where }), input);
  const rows = await db.expense.findMany({
    where,
    select: { id: true, ...purchaseFields, amountCents: true, createdAt: true },
    orderBy: [expenseOrder[input.sort], { id: input.sort === "recentes" ? "desc" : "asc" }],
    skip: (result.page - 1) * result.pageSize,
    take: result.pageSize,
  });
  return {
    ...result,
    rows: rows.map((row) => ({
      id: row.id,
      supplier: row.supplier.name,
      reason: row.reasonText,
      amountCents: row.amountCents,
      competence: toDateOnlyString(row.competence),
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

export async function listPayables(db: FinanceDatabase, input: PayableListInput) {
  const status = input.status ?? (input.expenseId ? "todas" : "abertas");
  // Until supplier payments are recorded, the nominal amount is the full open balance.
  const where: Prisma.PayableInstallmentWhereInput = {
    expense: expenseWhere(input),
    ...(input.expenseId && { expenseId: input.expenseId }),
    ...(status === "abertas" && { amountCents: { gt: 0 } }),
    ...(status === "quitadas" && { amountCents: 0 }),
    dueDate: {
      ...(input.dueFrom && { gte: toDateOnly(input.dueFrom) }),
      ...(input.dueTo && { lte: toDateOnly(input.dueTo) }),
    },
  };
  const result = pagination(await db.payableInstallment.count({ where }), input);
  const rows = await db.payableInstallment.findMany({
    where,
    select: { id: true, amountCents: true, dueDate: true, expense: { select: purchaseFields } },
    orderBy: [{ dueDate: input.sort === "vencimento" ? "asc" : "desc" }, { id: "asc" }],
    skip: (result.page - 1) * result.pageSize,
    take: result.pageSize,
  });
  return {
    ...result,
    rows: rows.map((row) => ({
      id: row.id,
      amountCents: row.amountCents,
      openCents: row.amountCents,
      dueDate: toDateOnlyString(row.dueDate),
      supplier: row.expense.supplier.name,
      reason: row.expense.reasonText,
      competence: toDateOnlyString(row.expense.competence),
    })),
  };
}
