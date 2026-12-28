import { badRequest } from "../../trpc/errors.js";
import { adjustedPrincipalCents } from "./contract-renegotiation.js";
import { installmentTerms, keptTerms, type InstallmentTerms } from "./installment-terms.js";
import type { SettlementItem } from "./settlement-data.js";
import { isPunctualityDiscount } from "./settlement-history.js";
import { termsBase, termsOn } from "./student-ledger-charge.js";
import { percentOf, termsProblem } from "./student-ledger-terms.js";

/** What a contract priced by its total reads its percentages over; null in a monthly one. */
export type TotalReference = { cents: number } | null;
type Terms = ReturnType<typeof termsOn>;

export function totalReference(
  contract: { pricedByTotal: boolean; fixedDiscountCents: number | null },
  monthlyCents: number | null,
): TotalReference {
  if (!contract.pricedByTotal || !monthlyCents) return null;
  return { cents: termsBase(monthlyCents, contract.fixedDiscountCents) };
}

/** What the terms are over: the amount before the discount a payment on time earned. */
export const nominalCents = (item: SettlementItem): number =>
  adjustedPrincipalCents(item) -
  item.adjustments
    .filter((row) => isPunctualityDiscount(row) && !row.chargeOnly)
    .reduce((sum, row) => sum + row.amountCents, 0);

const moneyOf = (terms: InstallmentTerms, baseCents: number): Terms =>
  termsOn(baseCents, {
    interestPct: terms.interestRatePctMonthly,
    punctualityPct: terms.punctualityDiscountPct,
    lateFeeCents: terms.fixedLateFeeCents,
    discountCents: null,
  });

/** The same money over another amount; null when following the contract already gives it. */
function restated(
  money: Terms,
  { contract, baseCents }: { contract: InstallmentTerms; baseCents: number },
): InstallmentTerms | null {
  const problem = termsProblem({ cents: baseCents, terms: { ...money, discount: null } });
  if (problem) throw badRequest(`Em uma das parcelas, ${problem}`);
  const followed = moneyOf(contract, baseCents);
  const follows =
    followed.interest === money.interest &&
    followed.punctuality === money.punctuality &&
    followed.lateFee === money.lateFee;
  if (follows) return null;
  return keptTerms({
    interestRatePctMonthly: percentOf(money.interest, baseCents),
    punctualityDiscountPct: percentOf(money.punctuality, baseCents),
    fixedLateFeeCents: money.lateFee,
  });
}

/** The terms of the contract in each installment: the same reais, whatever it is worth. */
export const sharedTerms = (
  contract: InstallmentTerms,
  { reference, baseCents }: { reference: { cents: number }; baseCents: number },
): InstallmentTerms | null => restated(moneyOf(contract, reference.cents), { contract, baseCents });

/** What the installment had agreed, in the same reais over the amount it now has. */
export function carriedTerms(
  item: SettlementItem,
  { contract, baseCents }: { contract: InstallmentTerms; baseCents: number },
): InstallmentTerms | null {
  const terms = installmentTerms(item) ?? contract;
  return restated(moneyOf(terms, nominalCents(item)), { contract, baseCents });
}
