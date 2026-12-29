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

type Priced = {
  pricedByTotal: boolean;
  fixedDiscountCents: number | null;
  monthlyAmountCents: number | null;
};
const baseOf = ({ monthlyAmountCents, fixedDiscountCents }: Priced): number =>
  termsBase(monthlyAmountCents ?? 0, fixedDiscountCents);
export function totalReference(contract: Priced): TotalReference {
  if (!contract.pricedByTotal || !contract.monthlyAmountCents) return null;
  return { cents: baseOf(contract) };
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

type Side = Priced & InstallmentTerms;
/**
 * New terms of the contract over what was agreed only for this installment: in reais, it takes the
 * terms that changed and that it had as in the contract, and keeps the ones of its own.
 */
export function mergedTerms(
  own: InstallmentTerms,
  input: { before: Side; after: Side; ownBaseCents: number; baseCents: number },
): InstallmentTerms | null {
  const { before, after, ownBaseCents, baseCents } = input;
  const mine = moneyOf(own, ownBaseCents);
  const was = moneyOf(before, baseOf(before));
  const is = moneyOf(after, baseOf(after));
  const next = { ...mine };
  for (const name of ["interest", "punctuality", "lateFee"] as const)
    if (mine[name] === was[name]) next[name] = is[name];
  return restated(next, { contract: after, baseCents });
}

/** What the installment had agreed, in the same reais over the amount it now has. */
export function carriedTerms(
  item: SettlementItem,
  { contract, baseCents }: { contract: InstallmentTerms; baseCents: number },
): InstallmentTerms | null {
  const terms = installmentTerms(item) ?? contract;
  return restated(moneyOf(terms, nominalCents(item)), { contract, baseCents });
}

export const isFixed = ({ role }: SettlementItem["adjustments"][number]): boolean =>
  role === "FIXED_DISCOUNT";
/** The discount for any day, written on the installment apart from its amount. */
export const fixedOf = (item: SettlementItem): number =>
  -item.adjustments.filter((row) => isFixed(row)).reduce((sum, row) => sum + row.amountCents, 0);
