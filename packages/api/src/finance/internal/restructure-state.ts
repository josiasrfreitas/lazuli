import type { Prisma } from "@lazuli/db";
import { z } from "@lazuli/validators";
import { remainingAllocationCents } from "./payment-net.js";
import { agreedTerms, storedTermsSchema, type InstallmentTerms } from "./installment-terms.js";
import { isBackdatedCorrection } from "./settlement-history.js";
import { termsSelect } from "./restructure-terms.js";
import { toDateOnlyString, type FinanceDatabase } from "./shared.js";

const installmentState = z.object({
  dueDate: z.string(),
  amountCents: z.number(),
  suspendedUntil: z.string().nullable(),
  overdueEmailSentAt: z.string().nullable(),
  sequenceNumber: z.number(),
  /** Card fee agreed for a book's installment; absent from records older than it. */
  cardFeeCents: z.number().nullable().optional(),
  deleted: z.boolean(),
  waived: z.boolean(),
  paidCents: z.number(),
  adjustmentIds: z.array(z.string()),
  agreementIds: z.array(z.string()),
});
/** Totals of a book, which follow the amounts of its installments. */
const saleState = z.object({
  chargedAmountCents: z.number().nullable(),
  cardFeeCents: z.number().nullable(),
  quotedInstallmentCents: z.number(),
});
const contractState = z.record(z.union([z.string(), z.number(), z.boolean(), z.null()]));

/** What a restructure changed, kept inside its audit record so it can be undone exactly. */
export const undoDataSchema = z.object({
  /** Only the contract fields that changed. */
  contract: z.object({ before: contractState, after: contractState }),
  orders: z.array(
    z.object({ id: z.string(), dueDay: z.number(), sale: saleState.nullable().optional() }),
  ),
  installments: z.array(
    z.object({
      id: z.string(),
      orderId: z.string(),
      /** Null when the restructure created the installment. */
      before: installmentState.nullable(),
      after: installmentState,
    }),
  ),
  /** Terms an installment came to keep, or stopped keeping; null follows the contract. */
  terms: z
    .array(
      z.object({
        id: z.string(),
        before: storedTermsSchema.nullable(),
        after: storedTermsSchema.nullable(),
      }),
    )
    .optional(),
});
export type UndoData = z.infer<typeof undoDataSchema>;
export type InstallmentState = z.infer<typeof installmentState>;
type ContractState = z.infer<typeof contractState>;
type Row = {
  orderId: string;
  state: InstallmentState;
  agreedTerms: InstallmentTerms | null;
  /** Discounts and interest left by payments that were later returned in full. */
  returnedAdjustmentIds: string[];
};
export type TuitionState = {
  contract: ContractState;
  orders: UndoData["orders"];
  installments: Map<string, Row>;
};

const stateInclude = {
  adjustments: {
    where: { deletedAt: null },
    select: { id: true, role: true, paymentAllocationId: true },
    orderBy: { id: "asc" },
  },
  agreements: { where: { deletedAt: null }, select: { id: true }, orderBy: { id: "asc" } },
  allocations: {
    where: { deletedAt: null, paymentEntry: { deletedAt: null } },
    select: {
      id: true,
      amountCents: true,
      reversals: {
        where: { deletedAt: null, reversal: { deletedAt: null } },
        select: { amountCents: true },
      },
    },
  },
} satisfies Prisma.InstallmentInclude;

type StoredRow = Prisma.InstallmentGetPayload<{ include: typeof stateInclude }>;

/** Entries of a receipt returned in full; one without a known origin always counts as a change. */
function returnedAdjustments({ adjustments, allocations }: StoredRow): string[] {
  const returned = new Set(
    allocations.filter((row) => remainingAllocationCents(row) === 0).map((row) => row.id),
  );
  return adjustments
    .filter((row) => row.paymentAllocationId !== null && returned.has(row.paymentAllocationId))
    .map((row) => row.id);
}

function installmentRow(row: StoredRow): Row {
  return {
    orderId: row.orderId,
    agreedTerms: agreedTerms(row),
    returnedAdjustmentIds: returnedAdjustments(row),
    state: {
      dueDate: toDateOnlyString(row.dueDate),
      amountCents: row.amountCents,
      suspendedUntil: row.suspendedUntil && toDateOnlyString(row.suspendedUntil),
      overdueEmailSentAt: row.overdueD30EmailSentAt?.toISOString() ?? null,
      sequenceNumber: row.sequenceNumber,
      cardFeeCents: row.plannedCardFeeCents,
      deleted: row.deletedAt !== null,
      waived: row.waivedAt !== null,
      paidCents: row.allocations.reduce((sum, line) => sum + remainingAllocationCents(line), 0),
      // Corrections are worked out again whenever the other facts change, so never a change.
      adjustmentIds: row.adjustments
        .filter((line) => !isBackdatedCorrection(line))
        .map((line) => line.id),
      agreementIds: row.agreements.map((line) => line.id),
    },
  };
}

/** Terms, tuition and books of one contract, removed installments included. */
export async function readTuitionState(
  database: FinanceDatabase,
  contractId: string,
): Promise<TuitionState> {
  const { endsOn, ...terms } = await database.contract.findFirstOrThrow({
    where: { id: contractId },
    select: { ...termsSelect, endsOn: true, durationMonths: true },
  });
  const contract: ContractState = { endsOn: endsOn && toDateOnlyString(endsOn) };
  for (const [field, value] of Object.entries(terms))
    contract[field] = value !== null && typeof value === "object" ? value.toNumber() : value;
  const orders = await database.order.findMany({
    where: { contractId, kind: { in: ["TUITION", "MATERIAL"] }, cancelledAt: null },
    select: {
      id: true,
      dueDay: true,
      material: {
        select: { chargedAmountCents: true, cardFeeCents: true, quotedInstallmentCents: true },
      },
    },
    orderBy: { id: "asc" },
  });
  const rows = await database.installment.findMany({
    where: {
      orderId: { in: orders.map((row) => row.id) },
      // Naming the field, even without a condition, turns off the filter that hides removed rows.
      deletedAt: {},
    },
    include: stateInclude,
  });
  return {
    contract,
    orders: orders.map(({ material, ...order }) => ({ ...order, sale: material })),
    installments: new Map(rows.map((row) => [row.id, installmentRow(row)])),
  };
}

/** Numbers and email marks move without the restructure, so they never count as a change. */
export function sameState(left: InstallmentState, right: InstallmentState): boolean {
  const facts = ({
    sequenceNumber: _sequence,
    overdueEmailSentAt: _email,
    ...state
  }: InstallmentState): string => JSON.stringify(Object.entries(state).toSorted());
  return facts(left) === facts(right);
}

export function undoData(before: TuitionState, after: TuitionState): UndoData {
  const fields = Object.keys(after.contract).filter(
    (field) => before.contract[field] !== after.contract[field],
  );
  const pick = (state: ContractState): ContractState =>
    Object.fromEntries(fields.map((field) => [field, state[field] ?? null]));
  // A book bought here has its own way back, so only orders that already existed count.
  const known = new Set(before.orders.map((row) => row.id));
  const installments = [...after.installments].flatMap(([id, row]) => {
    if (!known.has(row.orderId)) return [];
    const previous = before.installments.get(id)?.state ?? null;
    if (previous && sameState(previous, row.state)) return [];
    return [{ id, orderId: row.orderId, before: previous, after: row.state }];
  });
  const terms = [...after.installments].flatMap(([id, row]) => {
    const previous = before.installments.get(id);
    if (!previous || JSON.stringify(previous.agreedTerms) === JSON.stringify(row.agreedTerms))
      return [];
    return [{ id, before: previous.agreedTerms, after: row.agreedTerms }];
  });
  const touched = new Set(installments.map((row) => row.orderId));
  return {
    contract: { before: pick(before.contract), after: pick(after.contract) },
    orders: before.orders.filter((row) => touched.has(row.id)),
    installments,
    ...(terms.length > 0 && { terms }),
  };
}
