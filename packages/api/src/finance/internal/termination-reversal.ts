import type { Prisma } from "@lazuli/db";
import { reversalChargesAgain } from "@lazuli/domain";
import { remainingAllocationCents } from "./payment-net.js";
import type { ReversePaymentInput } from "./payment-reversals.js";
import { readTerminationSnapshot, type TerminationSnapshot } from "./termination-snapshot.js";
import { toDateOnlyString, type FinanceDatabase } from "./shared.js";

type Input = {
  database: FinanceDatabase;
  values: ReversePaymentInput;
  staffUserId: string;
  now: Date;
};

/** Holds the contracts, so that a termination in progress finishes before the money goes back. */
export async function lockReversedContracts({
  database,
  values,
}: Pick<Input, "database" | "values">): Promise<void> {
  const contracts = await database.contract.findMany({
    where: {
      orders: { some: { installments: { some: { allocations: { some: reversed(values) } } } } },
    },
    select: { id: true },
    orderBy: { id: "asc" },
  });
  for (const { id } of contracts)
    await database.$queryRaw`SELECT id FROM "Contract" WHERE id = ${id}::uuid FOR UPDATE`;
}

const tuitionSelect = {
  id: true,
  dueDate: true,
  amountCents: true,
  waivedAt: true,
  adjustments: { where: { deletedAt: null }, select: { id: true, amountCents: true } },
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
  order: { select: { kind: true, cancelledAt: true, contract: true } },
} satisfies Prisma.InstallmentSelect;
type Tuition = Prisma.InstallmentGetPayload<{ select: typeof tuitionSelect }>;
type Ended = { contractId: string; snapshot: TerminationSnapshot };

/** Null when the ending has no say: a contract in force, a book, or tuition forgiven before it. */
function endedContract(row: Tuition): Ended | null {
  const { kind, cancelledAt, contract } = row.order;
  if (kind !== "TUITION" || cancelledAt || !contract?.terminatedAt || contract.deletedAt)
    return null;
  const snapshot = readTerminationSnapshot({ ...contract, terminatedAt: contract.terminatedAt });
  const waivedBefore =
    row.waivedAt && !snapshot.reversedTuition[row.id] && !snapshot.lines.some(isLine(row.id));
  return waivedBefore ? null : { contractId: contract.id, snapshot };
}

const isLine =
  (id: string) =>
  (line: { id: string }): boolean =>
    line.id === id;

export type ReversalConsequence = {
  /** Of what is still available in the line, how much is charged again by each kind of reversal. */
  chargedAgainCents: Record<ReversePaymentInput["kind"], number>;
  /** Whether `chargeAgain: false` is accepted, because the contract has already ended. */
  mayForgive: boolean;
};

/** What the screen says before confirming. For part of a line, that part follows the same path. */
export async function reversalConsequences(
  database: FinanceDatabase,
  lines: { id: string; installmentId: string; availableAmountCents: number }[],
): Promise<Map<string, ReversalConsequence>> {
  const rows = await database.installment.findMany({
    where: { id: { in: lines.map((line) => line.installmentId) } },
    select: tuitionSelect,
  });
  return new Map(
    lines.map(({ id, installmentId, availableAmountCents }) => {
      const row = rows.find((installment) => installment.id === installmentId);
      const ended = row && endedContract(row);
      const charged = (kind: ReversePaymentInput["kind"]): number => {
        if (!row || row.order.cancelledAt || (row.waivedAt && !ended)) return 0;
        return !ended || reversalChargesAgain({ kind, ...dates(row, ended) })
          ? availableAmountCents
          : 0;
      };
      const chargedAgainCents = {
        CANCELLATION: charged("CANCELLATION"),
        REFUND: charged("REFUND"),
      };
      return [
        id,
        { chargedAgainCents, mayForgive: Boolean(ended) && chargedAgainCents.CANCELLATION > 0 },
      ];
    }),
  );
}

function dates(row: Tuition, { snapshot }: Ended): { dueDate: string; effectiveDate: string } {
  return { dueDate: toDateOnlyString(row.dueDate), effectiveDate: snapshot.effectiveDate };
}

/** Applies the rule to the tuition of ended contracts, after the reversal was recorded. */
export async function settleReversedTuition(
  input: Input,
): Promise<{ chargedAgainCents: number; releasedCents: number }> {
  const { database, values } = input;
  const rows = await database.installment.findMany({
    where: { allocations: { some: reversed(values) }, deletedAt: null },
    select: tuitionSelect,
    orderBy: { id: "asc" },
  });
  const totals = { chargedAgainCents: 0, releasedCents: 0 };
  const contracts = new Map<string, { stored: Prisma.JsonObject; tuition: ReversedTuition }>();
  for (const row of rows) {
    const ended = endedContract(row);
    if (!ended) continue;
    const entry = contracts.get(ended.contractId) ?? {
      stored: row.order.contract!.terminationSnapshot as Prisma.JsonObject,
      tuition: ended.snapshot.reversedTuition,
    };
    const amountCents = reversedCents(values, row);
    const chargesAgain = reversalChargesAgain({
      kind: values.kind,
      ...dates(row, ended),
      forgiven: values.chargeAgain === false,
    });
    totals[chargesAgain ? "chargedAgainCents" : "releasedCents"] += amountCents;
    const next = await reviseDueAmount(input, {
      row,
      before: entry.tuition[row.id],
      amountCents,
      chargesAgain,
    });
    contracts.set(ended.contractId, {
      ...entry,
      tuition: { ...entry.tuition, [row.id]: next },
    });
  }
  for (const [id, { stored, tuition }] of contracts)
    await database.contract.update({
      where: { id },
      data: { terminationSnapshot: { ...stored, reversedTuition: tuition } },
    });
  return totals;
}

type ReversedTuition = TerminationSnapshot["reversedTuition"];

async function reviseDueAmount(
  input: Input,
  {
    row,
    before,
    amountCents,
    chargesAgain,
  }: {
    row: Tuition;
    before: ReversedTuition[string] | undefined;
    amountCents: number;
    chargesAgain: boolean;
  },
): Promise<ReversedTuition[string]> {
  // Until the first reversal, all that was still due for it is what had been paid.
  const due = before?.dueCents ?? paidCents(row) + amountCents;
  const dueCents = chargesAgain ? due : due - amountCents;
  const adjustmentId = await setDueAmount(input, {
    row,
    dueCents,
    adjustmentId: before?.adjustmentId ?? null,
  });
  return { dueCents, adjustmentId };
}

function reversedCents(values: ReversePaymentInput, { allocations }: Tuition): number {
  return values.allocations
    .filter((line) => allocations.some(({ id }) => id === line.paymentAllocationId))
    .reduce((sum, line) => sum + line.amountCents, 0);
}

function paidCents({ allocations }: Tuition): number {
  return allocations.reduce((sum, row) => sum + remainingAllocationCents(row), 0);
}

/** Leaves the installment due for exactly this much, keeping its original amount on record. */
async function setDueAmount(
  { database, staffUserId, now }: Input,
  { row, dueCents, adjustmentId }: { row: Tuition; dueCents: number; adjustmentId: string | null },
): Promise<string | null> {
  if (dueCents <= paidCents(row) && row.waivedAt) return adjustmentId;
  const waived = dueCents <= 0;
  await database.installment.update({
    where: { id: row.id },
    data: {
      waivedAt: waived ? now : null,
      waivedReason: waived ? "Pagamento devolvido depois do fim do contrato" : null,
      updatedById: staffUserId,
    },
  });
  const original = row.adjustments
    .filter(({ id }) => id !== adjustmentId)
    .reduce((sum, adjustment) => sum + adjustment.amountCents, row.amountCents);
  if (waived || dueCents >= original) return adjustmentId;
  const data = { amountCents: dueCents - original, updatedById: staffUserId };
  if (adjustmentId) {
    await database.installmentAdjustment.update({ where: { id: adjustmentId }, data });
    return adjustmentId;
  }
  const created = await database.installmentAdjustment.create({
    data: {
      ...data,
      installmentId: row.id,
      type: "DISCOUNT",
      reason: "Parte que deixou de ser devida com o fim do contrato",
      createdById: staffUserId,
    },
    select: { id: true },
  });
  return created.id;
}

function reversed(values: ReversePaymentInput): Prisma.PaymentAllocationWhereInput {
  return { id: { in: values.allocations.map((row) => row.paymentAllocationId) } };
}
