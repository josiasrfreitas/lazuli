ALTER TABLE "Expense"
  ADD COLUMN "recurrenceStartsOn" DATE,
  ADD COLUMN "recurrenceEndsOn" DATE,
  ADD COLUMN "firstRecurringDueDate" DATE,
  ADD CONSTRAINT "Expense_recurrence_dates_check" CHECK (
    ("recurrenceStartsOn" IS NULL AND "firstRecurringDueDate" IS NULL AND "recurrenceEndsOn" IS NULL)
    OR ("recurrenceStartsOn" IS NOT NULL AND "firstRecurringDueDate" IS NOT NULL
      AND ("recurrenceEndsOn" IS NULL OR "recurrenceEndsOn" >= "recurrenceStartsOn"))
  );

ALTER TABLE "PayableInstallment"
  ADD COLUMN "occurrenceCompetence" DATE,
  ADD CONSTRAINT "PayableInstallment_occurrence_month_check"
    CHECK (EXTRACT(DAY FROM "occurrenceCompetence") = 1);

CREATE UNIQUE INDEX "PayableInstallment_expenseId_occurrenceCompetence_key"
  ON "PayableInstallment" ("expenseId", "occurrenceCompetence");
