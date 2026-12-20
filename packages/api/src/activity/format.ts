import type { PaymentOperationInput } from "@lazuli/validators";
const CENTS_PER_UNIT = 100;
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export function activityMoney(cents: number): string {
  return money.format(cents / CENTS_PER_UNIT);
}

/** Fine and interest typed at the counter, so the activity says what was charged beyond the bill. */
export function manualChargesDescription(input: PaymentOperationInput): string {
  const charges = input.receipts.flatMap((receipt) =>
    receipt.allocations.flatMap((row) => (row.charges ? [row.charges] : [])),
  );
  const lateFee = charges.reduce((sum, row) => sum + (row.lateFeeCents ?? 0), 0);
  const interest = charges.reduce((sum, row) => sum + (row.interestCents ?? 0), 0);
  const ratesOnly = charges.flatMap((row) =>
    row.interestCents === undefined && row.interestPct ? [`${row.interestPct}%`] : [],
  );
  return [
    lateFee > 0 ? ` Multa: ${activityMoney(lateFee)}.` : "",
    interest > 0 ? ` Juros: ${activityMoney(interest)}.` : "",
    ratesOnly.length > 0 ? ` Juros: ${ratesOnly.join(", ")}.` : "",
  ].join("");
}
