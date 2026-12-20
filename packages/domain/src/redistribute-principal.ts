import { splitPrincipal } from "./installment-amounts.js";

type ScheduleLine = { dueDate: string; amountCents?: number | undefined };
const MAX_CENTS = 2_147_483_647;

function validAmount(amount: number): boolean {
  return Number.isInteger(amount) && amount > 0 && amount <= MAX_CENTS;
}

/** Honor fixed amounts and put the remainder on the last unspecified date, in input order. */
export function redistributePrincipal(
  totalCents: number,
  schedule: readonly ScheduleLine[],
): { dueDate: string; amountCents: number }[] {
  if (!validAmount(totalCents) || schedule.length === 0)
    throw new Error("Informe o total e pelo menos um vencimento.");
  let remaining = totalCents;
  let open = 0;
  for (const { amountCents } of schedule) {
    if (amountCents === undefined) open++;
    else if (validAmount(amountCents)) remaining -= amountCents;
    else throw new Error("Cada valor deve ser positivo e em centavos inteiros.");
  }
  if (remaining < open || (open === 0 && remaining !== 0))
    throw new Error("Confira a soma das parcelas e mantenha ao menos um centavo por vencimento.");
  const amounts = open ? splitPrincipal(remaining, open) : [];
  let index = 0;
  return schedule.map(({ dueDate, amountCents }) => ({
    dueDate,
    amountCents: amountCents ?? amounts[index++]!,
  }));
}
