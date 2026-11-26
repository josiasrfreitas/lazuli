import assert from "node:assert/strict";
import { it } from "node:test";
import { expenseInstallments } from "../src/expense-installments.js";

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
