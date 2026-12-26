import type { Prisma } from "@lazuli/db";
import { z } from "@lazuli/validators";
import { remainingAllocationCents } from "./payment-net.js";
import { CORRECTION_REASONS } from "./settlement-history.js";
import { PAYMENT_REASONS } from "./settlement-write.js";
import { termsSelect } from "./restructure-terms.js";
import { toDateOnlyString, type FinanceDatabase } from "./shared.js";

const installmentState = z.object({
  dueDate: z.string(),
  amountCents: z.number(),
  suspendedUntil: z.string().nullable(),
  overdueEmailSentAt: z.string().nullable(),
  sequenceNumber: z.number(),
  deleted: z.boolean(),
  waived: z.boolean(),
  paidCents: z.number(),
  adjustmentIds: z.array(z.string()),
  agreementIds: z.array(z.string()),
});
const contractState = z.record(z.union([z.string(), z.number(), z.null()]));

/** What a restructure changed, kept inside its audit record so it can be undone exactly. */
export const undoDataSchema = z.object({
  /** Only the contract fields that changed. */
  contract: z.object({ before: contractState, after: contractState }),
  orders: z.array(z.object({ id: z.string(), dueDay: z.number() })),
  installments: z.array(
    z.object({
      id: z.string(),
      orderId: z.string(),
      /** Null when the restructure created the installment. */
      before: installmentState.nullable(),
      after: installmentState,
    }),
  ),
});
export type UndoData = z.infer<typeof undoDataSchema>;
export type InstallmentState = z.infer<typeof installmentState>;
type ContractState = z.infer<typeof contractState>;
type Row = {
  orderId: string;
  state: InstallmentState;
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
    select: { id: true, reason: true, effectiveDate: true, createdAt: true },
    orderBy: { id: "asc" },
  },
  agreements: { where: { deletedAt: null }, select: { id: true }, orderBy: { id: "asc" } },
  allocations: {
    where: { deletedAt: null, paymentEntry: { deletedAt: null } },
    select: {
      amountCents: true,
      paymentEntry: { select: { date: true, createdAt: true } },
      reversals: {
        where: { deletedAt: null, reversal: { deletedAt: null } },
        select: { amountCents: true },
      },
    },
  },
} satisfies Prisma.InstallmentInclude;

/** Worked out again from the other facts whenever they change, so never a change themselves. */
const DERIVED: ReadonlySet<string> = new Set(Object.values(CORRECTION_REASONS));
type StoredRow = Prisma.InstallmentGetPayload<{ include: typeof stateInclude }>;

/** A payment writes its adjustments just before itself, so each belongs to the next one that day. */
function returnedAdjustments({ adjustments, allocations }: StoredRow): string[] {
  const payments = allocations.toSorted(
    (left, right) => left.paymentEntry.createdAt.getTime() - right.paymentEntry.createdAt.getTime(),
  );
  return adjustments
    .filter(({ reason, effectiveDate, createdAt }) => {
      if (!reason || !PAYMENT_REASONS.has(reason)) return false;
      const payment = payments.find(
        ({ paymentEntry }) =>
          paymentEntry.createdAt >= createdAt &&
          paymentEntry.date.getTime() === effectiveDate?.getTime(),
      );
      return payment !== undefined && remainingAllocationCents(payment) === 0;
    })
    .map((line) => line.id);
}

function installmentRow(row: StoredRow): Row {
  return {
    orderId: row.orderId,
    returnedAdjustmentIds: returnedAdjustments(row),
    state: {
      dueDate: toDateOnlyString(row.dueDate),
      amountCents: row.amountCents,
      suspendedUntil: row.suspendedUntil && toDateOnlyString(row.suspendedUntil),
      overdueEmailSentAt: row.overdueD30EmailSentAt?.toISOString() ?? null,
      sequenceNumber: row.sequenceNumber,
      deleted: row.deletedAt !== null,
      waived: row.waivedAt !== null,
      paidCents: row.allocations.reduce((sum, line) => sum + remainingAllocationCents(line), 0),
      adjustmentIds: row.adjustments
        .filter((line) => !DERIVED.has(line.reason ?? ""))
        .map((line) => line.id),
      agreementIds: row.agreements.map((line) => line.id),
    },
  };
}

/** Terms and tuition of one contract, removed installments included. */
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
    where: { contractId, kind: "TUITION", cancelledAt: null },
    select: { id: true, dueDay: true },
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
    orders,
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
  const installments = [...after.installments].flatMap(([id, row]) => {
    const previous = before.installments.get(id)?.state ?? null;
    if (previous && sameState(previous, row.state)) return [];
    return [{ id, orderId: row.orderId, before: previous, after: row.state }];
  });
  const touched = new Set(installments.map((row) => row.orderId));
  return {
    contract: { before: pick(before.contract), after: pick(after.contract) },
    orders: before.orders.filter((row) => touched.has(row.id)),
    installments,
  };
}
