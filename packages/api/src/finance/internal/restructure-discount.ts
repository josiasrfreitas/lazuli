import type { ContractRestructurePreview } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import { adjustedPrincipalCents } from "./contract-renegotiation.js";
import { keptReason } from "./restructure-shift.js";
import { destinations, isOverdue, isSettled, newAmounts } from "./restructure-terms-scope.js";
import type { previewTerms } from "./restructure-terms.js";
import type { SettlementItem } from "./settlement-data.js";
import type { FinanceDatabase } from "./shared.js";
import { termsProblem } from "./student-ledger-terms.js";

type Operation = ContractRestructurePreview["operations"][number];
type Adjustment = SettlementItem["adjustments"][number];
type Revision = { installmentId: string; removedIds: string[]; discountCents: number };
export type DiscountPlan = {
  /** Every installment as it is worth under the new discount. */
  items: SettlementItem[];
  revisions: Revision[];
};
const REASON = "Desconto fixo do contrato";

const isFixed = ({ role }: Adjustment): boolean => role === "FIXED_DISCOUNT";
const fixedOf = (item: SettlementItem): number =>
  -item.adjustments.filter((row) => isFixed(row)).reduce((sum, row) => sum + row.amountCents, 0);

const planned = (installmentId: string, discountCents: number): Adjustment => {
  const now = new Date();
  return {
    id: `new:${installmentId}`,
    installmentId,
    type: "DISCOUNT",
    role: "FIXED_DISCOUNT",
    amountCents: -discountCents,
    reason: REASON,
    chargeOnly: false,
    renegotiationId: null,
    paymentAllocationId: null,
    agreementId: null,
    ratePct: null,
    rateMonthlyPct: null,
    rateBasisCents: null,
    overdueDays: null,
    effectiveDate: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    createdById: null,
    updatedById: null,
  };
};

type Context = {
  before: number;
  discountCents: number;
  scope: "UPCOMING" | "ALL" | undefined;
  landing: ReturnType<typeof destinations>;
  amounts: ReturnType<typeof newAmounts>;
  today: string;
};

/** Paid, negotiated, waived or on its way out: its discount is not of the contract any more. */
const isUntouched = (item: SettlementItem): boolean =>
  item.order.kind === "TUITION" &&
  item.waivedAt === null &&
  keptReason(item) === null &&
  !isSettled(item);

function isReached(item: SettlementItem, { before, scope, landing, today }: Context): boolean {
  const moved = landing.get(item.id);
  if (moved === null || !isUntouched(item) || fixedOf(item) !== before) return false;
  return scope === "ALL" || !isOverdue(item, { moved, today });
}

function assertFits(item: SettlementItem, { before, discountCents, amounts }: Context): void {
  // A new amount in the same change is already told without the discount.
  if (amounts.get(item.id) !== undefined) return;
  const problem = termsProblem({
    cents: adjustedPrincipalCents(item) + before,
    terms: { discount: discountCents, punctuality: null, interest: null },
  });
  if (problem) throw badRequest(`Parcela ${item.sequenceNumber}: ${problem}`);
}

/**
 * The discount of the contract for any day is written on each installment. A new one goes to the
 * installments that had the old one and are still untouched: what was paid, negotiated or given a
 * discount of its own keeps it, and so does what is overdue, unless the terms are for all.
 */
export function planDiscount(
  items: SettlementItem[],
  input: { terms: ReturnType<typeof previewTerms>; operations: Operation[]; today: string },
): DiscountPlan {
  const { terms, operations, today } = input;
  const before = terms.before.fixedDiscountCents ?? 0;
  const discountCents = terms.after.fixedDiscountCents ?? 0;
  if (before === discountCents) return { items, revisions: [] };
  const context: Context = {
    before,
    discountCents,
    scope: operations.find((row) => row.type === "SET_TERMS")?.scope,
    landing: destinations(operations),
    amounts: newAmounts(operations),
    today,
  };
  const reached = new Set(items.filter((item) => isReached(item, context)));
  for (const item of reached) assertFits(item, context);
  return {
    items: items.map((item) =>
      reached.has(item)
        ? {
            ...item,
            adjustments: [
              ...item.adjustments.filter((row) => !isFixed(row)),
              ...(discountCents > 0 ? [planned(item.id, discountCents)] : []),
            ],
          }
        : item,
    ),
    revisions: [...reached].map((item) => ({
      installmentId: item.id,
      removedIds: item.adjustments.filter((row) => isFixed(row)).map(({ id }) => id),
      discountCents,
    })),
  };
}

export async function saveDiscount(
  database: FinanceDatabase,
  {
    revisions,
    staffUserId,
    now,
  }: Pick<DiscountPlan, "revisions"> & { staffUserId: string; now: Date },
): Promise<void> {
  if (revisions.length === 0) return;
  await database.installmentAdjustment.updateMany({
    where: { id: { in: revisions.flatMap(({ removedIds }) => removedIds) } },
    data: { deletedAt: now, updatedById: staffUserId },
  });
  await database.installmentAdjustment.createMany({
    data: revisions
      .filter(({ discountCents }) => discountCents > 0)
      .map(({ installmentId, discountCents }) => ({
        ...fixedDiscountRow(discountCents, staffUserId),
        installmentId,
      })),
  });
}

/** The discount as it is written on an installment. */
export const fixedDiscountRow = (
  discountCents: number,
  staffUserId: string,
): {
  type: "DISCOUNT";
  role: "FIXED_DISCOUNT";
  amountCents: number;
  reason: string;
  createdById: string;
  updatedById: string;
} => ({
  type: "DISCOUNT",
  role: "FIXED_DISCOUNT",
  amountCents: -discountCents,
  reason: REASON,
  createdById: staffUserId,
  updatedById: staffUserId,
});
