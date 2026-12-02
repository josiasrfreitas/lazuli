import { lockExpenseRecurrence, type DatabaseClient, type TransactionClient } from "@lazuli/db";
import { monthlyExpenseForecastEnd, monthlyExpenseOccurrences } from "@lazuli/domain";

export async function extendExpenseForecast(db: DatabaseClient, now: Date): Promise<void> {
  const endsOn = monthlyExpenseForecastEnd(now);
  const horizon = new Date(endsOn);
  const expenses = await db.expense.findMany({
    where: {
      recurrenceStartsOn: { not: null },
      recurrenceEndsOn: null,
      competence: { lte: horizon },
      installments: { none: { occurrenceCompetence: { gte: horizon } } },
    },
    select: { id: true },
  });
  for (const { id } of expenses) {
    await db.$transaction((tx) => extendRecurrence(tx, { expenseId: id, endsOn }), {
      isolationLevel: "ReadCommitted",
    });
  }
}

async function extendRecurrence(
  db: TransactionClient,
  { expenseId, endsOn }: { expenseId: string; endsOn: string },
): Promise<void> {
  const expense = await lockExpenseRecurrence(db, expenseId);
  if (!expense || expense.recurrenceEndsOn) return;
  const startsOn = expense.competence.toISOString();
  const last = await db.payableInstallment.findFirst({
    where: { expenseId, occurrenceCompetence: { not: null } },
    orderBy: { occurrenceCompetence: "desc" },
    select: { occurrenceCompetence: true },
  });
  const occurrences = monthlyExpenseOccurrences({
    competence: startsOn.slice(0, "YYYY-MM".length),
    dueDate: expense.firstRecurringDueDate.toISOString(),
    amountCents: expense.amountCents,
    recurrence: { startsOn, endsOn },
    ...(last?.occurrenceCompetence && { afterCompetence: last.occurrenceCompetence.toISOString() }),
  });
  await db.payableInstallment.createMany({
    data: occurrences.map((row) => ({
      expenseId,
      occurrenceCompetence: new Date(row.competence),
      dueDate: new Date(row.dueDate),
      amountCents: row.amountCents,
    })),
    skipDuplicates: true,
  });
}
