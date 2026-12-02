import type { TransactionClient } from "@lazuli/db";
import { monthlyExpenseForecastEnd, monthlyExpenseOccurrences } from "@lazuli/domain";

/** Registration and each extension append a contiguous range in one database write. */
export async function extendExpenseForecast(db: TransactionClient, now: Date): Promise<void> {
  const endsOn = monthlyExpenseForecastEnd(now);
  const horizon = new Date(endsOn);
  const expenses = await db.expense.findMany({
    where: {
      recurrenceStartsOn: { not: null },
      recurrenceEndsOn: null,
      competence: { lte: horizon },
      installments: { none: { occurrenceCompetence: { gte: horizon } } },
    },
    select: {
      id: true,
      competence: true,
      firstRecurringDueDate: true,
      amountCents: true,
      installments: {
        where: { occurrenceCompetence: { not: null } },
        orderBy: { occurrenceCompetence: "desc" },
        take: 1,
        select: { occurrenceCompetence: true },
      },
    },
  });

  for (const expense of expenses) {
    if (!expense.firstRecurringDueDate) throw new Error("Missing first recurring due date");
    const startsOn = expense.competence.toISOString();
    const last = expense.installments[0]?.occurrenceCompetence;
    const occurrences = monthlyExpenseOccurrences({
      competence: startsOn.slice(0, "YYYY-MM".length),
      dueDate: expense.firstRecurringDueDate.toISOString(),
      amountCents: expense.amountCents,
      recurrence: { startsOn, endsOn },
      ...(last && { afterCompetence: last.toISOString() }),
    });
    await db.payableInstallment.createMany({
      data: occurrences.map((row) => ({
        expenseId: expense.id,
        occurrenceCompetence: new Date(row.competence),
        dueDate: new Date(row.dueDate),
        amountCents: row.amountCents,
      })),
      skipDuplicates: true,
    });
  }
}
