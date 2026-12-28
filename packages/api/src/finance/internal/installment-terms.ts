import { z } from "@lazuli/validators";
import { sql } from "kysely";
import type { SettlementItem } from "./settlement-data.js";

const MAX_PERCENT = 100;
const percent = z.number().min(0).max(MAX_PERCENT).nullable();
/** Null is an agreed absence of the term; zero is a term of zero. Neither is the empty column. */
export const storedTermsSchema = z
  .object({
    interestRatePctMonthly: percent,
    punctualityDiscountPct: percent,
    fixedLateFeeCents: z.number().int().nonnegative().nullable(),
  })
  .strict();
export type InstallmentTerms = z.infer<typeof storedTermsSchema>;

/** Only the terms an installment can keep; key order is fixed, so two can be compared as text. */
export function keptTerms(terms: InstallmentTerms): InstallmentTerms {
  const { interestRatePctMonthly, punctualityDiscountPct, fixedLateFeeCents } = terms;
  return storedTermsSchema.parse({
    interestRatePctMonthly,
    punctualityDiscountPct,
    fixedLateFeeCents,
  });
}

/** Null follows the contract. Any other content fails here instead of reading as zero. */
export function agreedTerms({
  agreedTerms: value,
}: Pick<SettlementItem, "agreedTerms">): InstallmentTerms | null {
  if (value === null) return null;
  return storedTermsSchema.parse(value);
}

/**
 * The one rule for which terms an installment has: its own, or else the contract's. Null when it
 * is not tuition of a contract. The late fee is only a suggestion and never enters a balance.
 */
export function installmentTerms(
  item: Pick<SettlementItem, "agreedTerms" | "order">,
): InstallmentTerms | null {
  const contract = item.order.kind === "TUITION" ? item.order.contract : null;
  if (!contract) return null;
  return (
    agreedTerms(item) ?? {
      interestRatePctMonthly: contract.interestRatePctMonthly?.toNumber() ?? null,
      punctualityDiscountPct: contract.punctualityDiscountPct?.toNumber() ?? null,
      fixedLateFeeCents: contract.fixedLateFeeCents,
    }
  );
}

/**
 * The same rule for the punctuality discount in SQL, over "Installment" and "Contract". A column
 * without the key fails the cast of the whole value instead of reading as no discount.
 */
export const punctualityPctSql = sql<number | null>`
  case
    when "Installment".agreed_terms is null then "Contract".punctuality_discount_pct
    when jsonb_exists("Installment".agreed_terms, 'punctualityDiscountPct')
      then ("Installment".agreed_terms ->> 'punctualityDiscountPct')::numeric
    else ("Installment".agreed_terms #>> '{}')::numeric end
`;
