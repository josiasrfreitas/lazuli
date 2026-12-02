import { lockExpenseRecurrence } from "@lazuli/db/expense-recurrence";
import type { ChangeExpenseRecurrence } from "@lazuli/validators";
import { badRequest, notFound } from "../../trpc/errors.js";
import { toDateOnly, type FinanceDatabase } from "./shared.js";

export async function changeExpenseRecurrence(
  db: FinanceDatabase,
  input: ChangeExpenseRecurrence,
): Promise<void> {
  const { expenseId } = input;
  const { month, endsOn } = await recurringMonth(db, input);
  // Payments lock installments in ID order. Read their history after any wait.
  const single = input.action === "adjust" && input.scope === "month";
  await db.$kysely
    .selectFrom("PayableInstallment")
    .select("id")
    .where("expenseId", "=", expenseId)
    .where("deleted_at", "is", null)
    .where("occurrenceCompetence", single ? "=" : ">=", month)
    .orderBy("id")
    .forUpdate()
    .execute();
  const unpaid = { expenseId, deletedAt: null, allocations: { none: {} } };
  if (input.action === "end") {
    const end = new Date(month);
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
    await db.expense.update({
      where: { id: expenseId },
      data: {
        recurrenceEndsOn: endsOn && endsOn < end ? endsOn : end,
      },
    });
    await db.payableInstallment.updateMany({
      where: { ...unpaid, occurrenceCompetence: { gt: month } },
      data: { deletedAt: new Date() },
    });
    return;
  }
  const result = await db.payableInstallment.updateMany({
    where: { ...unpaid, occurrenceCompetence: single ? month : { gte: month } },
    data: { amountCents: input.amountCents },
  });
  assertAdjustmentApplies(result.count, { single, endsOn });
  if (!single)
    await db.expense.update({ where: { id: expenseId }, data: { amountCents: input.amountCents } });
}

function assertAdjustmentApplies(
  updatedCount: number,
  { single, endsOn }: { single: boolean; endsOn: Date | null },
): void {
  if (updatedCount > 0) return;
  if (single) throw badRequest("Esta parcela tem histórico de pagamento.");
  if (endsOn) throw badRequest("Nenhuma parcela sem histórico de pagamento pode ser reajustada.");
}

async function recurringMonth(
  db: FinanceDatabase,
  { expenseId, competence }: ChangeExpenseRecurrence,
): Promise<{ month: Date; endsOn: Date | null }> {
  const rule = await lockExpenseRecurrence(db, expenseId);
  if (!rule) throw notFound("Recorrência não encontrada.");
  const month = toDateOnly(competence + "-01");
  const selected = await db.payableInstallment.findFirst({
    where: { expenseId, occurrenceCompetence: month },
    select: { id: true },
  });
  if (!selected || (rule.recurrenceEndsOn && month > rule.recurrenceEndsOn))
    throw badRequest("Informe uma competência prevista dentro da vigência.");

  return { month, endsOn: rule.recurrenceEndsOn };
}
