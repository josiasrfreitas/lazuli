import { splitPrincipal } from "./installment-amounts.js";
import { addCalendarMonths } from "./monthly-contract.js";

export function expenseInstallments(input: {
  amountCents: number;
  installmentCount: number;
  dueDate: string;
}): { amountCents: number; dueDate: string }[] {
  return splitPrincipal(input.amountCents, input.installmentCount).map((amountCents, index) => ({
    amountCents,
    dueDate: addCalendarMonths(input.dueDate, index),
  }));
}
