import type { Prisma } from "@lazuli/db";
import type {
  ExpenseFilterOptionsInput,
  ExpenseListInput,
  PayableListInput,
} from "@lazuli/validators";
import { payableBalances } from "./payable-balances.js";
import { toDateOnlyString, type FinanceDatabase } from "./shared.js";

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
    select: {
      id: true,
      ...purchaseFields,
      recurrenceStartsOn: true,
      recurrenceEndsOn: true,
      createdBy: { select: { name: true } },
      amountCents: true,
      createdAt: true,
    },
    orderBy: [expenseOrder[input.sort], { id: input.sort === "recentes" ? "desc" : "asc" }],
    skip: (result.page - 1) * result.pageSize,
    take: result.pageSize,
  });
  return {
    ...result,
    rows: rows.map((row) => ({
      id: row.id,
      supplier: row.supplier.name,
      recurrence: row.recurrenceStartsOn
        ? {
            startsOn: toDateOnlyString(row.recurrenceStartsOn),
            endsOn: row.recurrenceEndsOn ? toDateOnlyString(row.recurrenceEndsOn) : null,
          }
        : null,
      reason: row.reasonText,
      amountCents: row.amountCents,
      competence: toDateOnlyString(row.competence),
      createdAt: row.createdAt.toISOString(),
      author: row.createdBy.name,
    })),
  };
}

export async function listPayables(db: FinanceDatabase, input: PayableListInput) {
  const status = input.status ?? (input.expenseId ? "todas" : "abertas");
  let query = payableBalances(db);
  if (input.expenseId) query = query.where("expenseId", "=", input.expenseId);
  if (input.supplier) query = query.where("supplier", "=", input.supplier);
  if (input.reason) query = query.where("reason", "=", input.reason);
  if (input.dueFrom) query = query.where("dueDate", ">=", input.dueFrom);
  if (input.dueTo) query = query.where("dueDate", "<=", input.dueTo);
  if (status === "abertas") query = query.where("openCents", ">", 0);
  if (status === "quitadas") query = query.where("openCents", "=", 0);
  const { total } = await query
    .select((eb) => eb.fn.countAll().as("total"))
    .executeTakeFirstOrThrow();
  const result = pagination(Number(total), input);
  const rows = await query
    .selectAll()
    .orderBy("dueDate", input.sort === "vencimento" ? "asc" : "desc")
    .orderBy("id", "asc")
    .offset((result.page - 1) * result.pageSize)
    .limit(result.pageSize)
    .execute();
  return { ...result, rows };
}
