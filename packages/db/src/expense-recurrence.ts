import type { TransactionClient } from "./client.js";

type Recurrence = {
  competence: Date;
  recurrenceEndsOn: Date | null;
  firstRecurringDueDate: Date;
  amountCents: number;
};

/** Call inside a READ COMMITTED transaction before editing or extending the forecast. */
export async function lockExpenseRecurrence(
  db: Pick<TransactionClient, "$queryRaw">,
  expenseId: string,
): Promise<Recurrence | undefined> {
  const rows = await db.$queryRaw<Recurrence[]>`
    SELECT competence, "recurrenceEndsOn", "firstRecurringDueDate", "amountCents"
    FROM "Expense"
    WHERE id = ${expenseId}::uuid AND deleted_at IS NULL AND "recurrenceStartsOn" IS NOT NULL
    FOR NO KEY UPDATE
  `;
  return rows[0];
}
