import assert from "node:assert/strict";
import { it } from "node:test";
import {
  expenseInstallments,
  monthlyExpenseForecastEnd,
  monthlyExpenseOccurrences,
} from "../src/expense-installments.js";

void it("splits the total in cents and anchors every monthly due date to the first", () => {
  assert.deepEqual(
    expenseInstallments({ amountCents: 10000, installmentCount: 3, dueDate: "2023-12-31" }),
    [
      { amountCents: 3333, dueDate: "2023-12-31" },
      { amountCents: 3333, dueDate: "2024-01-31" },
      { amountCents: 3334, dueDate: "2024-02-29" },
    ],
  );
  assert.deepEqual(
    expenseInstallments({ amountCents: 3, installmentCount: 3, dueDate: "2026-01-31" }).map(
      (row) => row.dueDate,
    ),
    ["2026-01-31", "2026-02-28", "2026-03-31"],
  );
});

void it("bills each competence at full price with an independent month-end due date", () => {
  assert.deepEqual(
    monthlyExpenseOccurrences({
      competence: "2023-12",
      dueDate: "2024-01-31",
      amountCents: 31999,
      recurrence: { startsOn: "2023-12-20", endsOn: "2024-02-05" },
    }),
    [
      { competence: "2023-12-01", dueDate: "2024-01-31", amountCents: 31999 },
      { competence: "2024-01-01", dueDate: "2024-02-29", amountCents: 31999 },
      { competence: "2024-02-01", dueDate: "2024-03-31", amountCents: 31999 },
    ],
  );
});

void it("moves the inclusive twelve-month horizon at São Paulo midnight", () => {
  assert.equal(monthlyExpenseForecastEnd(new Date("2027-01-01T02:59:59.999Z")), "2027-11-01");
  assert.equal(monthlyExpenseForecastEnd(new Date("2027-01-01T03:00:00.000Z")), "2027-12-01");
});
