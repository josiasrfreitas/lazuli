const COST_DIGITS = 4;
export const costFormatter = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: COST_DIGITS,
  maximumFractionDigits: COST_DIGITS,
});
