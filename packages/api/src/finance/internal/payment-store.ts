import type {
  AdjustmentOwners,
  InstallmentAdjustment,
  PaymentAllocation,
  PaymentEntry,
} from "@lazuli/db";
import { linkAdjustments } from "@lazuli/db/adjustment-links";

import type { ManualCharges, PaymentCardFee } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import { releaseLeftovers } from "./canceled-leftovers.js";
import { assertFeeFitsMethod } from "./card-fee.js";
import { reconcileAfterPayment } from "./settlement-corrections.js";
import { moneyBRL, type FinanceDatabase, toDateOnlyString } from "./shared.js";

export type PaymentAllocationInput = {
  installmentId: string;
  amountCents: number;
  charges?: ManualCharges | undefined;
  /** Identity of a receipt that is being entered again, or that also gave credit to others. */
  receiptId?: string | undefined;
  creditFromId?: string | undefined;
};

export type LoadedInstallment = {
  id: string;
  amountCents: number;
  dueDate: Date;
  waivedAt: Date | null;
  order: {
    payerId: string | null;
    contract: { payerId: string; punctualityDiscountPct: { toNumber(): number } | null } | null;
    cancelledAt: Date | null;
  };
  adjustments: Array<{ amountCents: number }>;
  allocations: Array<{ amountCents: number }>;
};

export type PaymentEntrySummary = Pick<
  PaymentEntry,
  | "id"
  | "payerId"
  | "date"
  | "amountCents"
  | "method"
  | "externalInstallments"
  | "note"
  | "externalReference"
>;

export type PaymentAllocationSummary = Pick<
  PaymentAllocation,
  "id" | "paymentEntryId" | "installmentId" | "amountCents"
>;

const RECEIPT_ROLES: NonNullable<InstallmentAdjustment["role"]>[] = [
  "RECEIPT_INTEREST",
  "RECEIPT_PUNCTUALITY",
  "RECEIPT_LATE_FEE",
  "RECEIPT_TYPED_INTEREST",
  "RECEIPT_REPLACED_INTEREST",
  "RECEIPT_FORGIVENESS",
  "RECEIPT_WRITE_OFF",
];

export const paymentEntrySelect = {
  id: true,
  payerId: true,
  date: true,
  amountCents: true,
  method: true,
  externalInstallments: true,
  note: true,
  externalReference: true,
} as const;

export const paymentAllocationSelect = {
  id: true,
  paymentEntryId: true,
  installmentId: true,
  amountCents: true,
} as const;

/** What the database holds as one amount. */
const MAX_PAYMENT_CENTS = 2_147_483_647;

export async function persistPayment(input: {
  database: FinanceDatabase;
  values: {
    id?: string | undefined;
    /** First of the payments that share proofs. */
    groupId?: string | undefined;
    /** A receipt that only changes keeps the method it had, still offered or not. */
    keepsMethod?: true | undefined;
    commandId?: string | undefined;
    commandFingerprint?: string | undefined;
    payerId: string;
    date: Date;
    amountCents: number;
    method: PaymentEntry["method"];
    externalInstallments?: number | undefined;
    cardFee?: PaymentCardFee | undefined;
    note?: string | null | undefined;
    externalReference?: string | null | undefined;
    thirdPartyName?: string | null | undefined;
  };
  allocationRows: PaymentAllocationInput[];
  staffUserId: string;
}): Promise<{ paymentEntry: PaymentEntrySummary; allocations: PaymentAllocationSummary[] }> {
  if (input.values.amountCents > MAX_PAYMENT_CENTS)
    throw badRequest(
      `A soma deste pagamento passa do limite de ${moneyBRL(MAX_PAYMENT_CENTS)}. Registre em pagamentos separados.`,
    );
  const method = await paymentMethodFor(input.database, input.values);
  const externalInstallments = validatedExternalInstallments(
    input.values.externalInstallments,
    method.allowsExternalInstallments,
  );
  await assertFeeFitsMethod(input.database, {
    credit: method.allowsExternalInstallments,
    cardFee: input.values.cardFee,
    allocations: input.allocationRows,
  });
  const paymentEntry = await input.database.paymentEntry.create({
    data: {
      ...(input.values.id && { id: input.values.id }),
      groupId: input.values.groupId ?? null,
      payerId: input.values.payerId,
      commandId: input.values.commandId ?? null,
      commandFingerprint: input.values.commandFingerprint ?? null,
      date: input.values.date,
      amountCents: input.values.amountCents,
      method: input.values.method,
      externalInstallments,
      ...storedCardFee(input.values.cardFee),
      note: input.values.note ?? null,
      externalReference: input.values.externalReference ?? null,
      thirdPartyName: input.values.thirdPartyName?.trim() || null,
      createdById: input.staffUserId,
      updatedById: input.staffUserId,
    },
    select: paymentEntrySelect,
  });

  const allocations = await persistAllocations(input, paymentEntry.id);
  await claimEntries(input.database, allocations);
  await reconcileAfterPayment(input.database, {
    installmentIds: allocations.map((row) => row.installmentId),
    date: toDateOnlyString(input.values.date),
    staffUserId: input.staffUserId,
  });
  return { paymentEntry, allocations };
}

async function paymentMethodFor(
  database: FinanceDatabase,
  { method: code, keepsMethod }: { method: string; keepsMethod?: true | undefined },
): Promise<{ allowsExternalInstallments: boolean }> {
  const method = await database.paymentMethod.findFirst({
    where: { code, ...(keepsMethod ? {} : { active: true }), deletedAt: null },
    select: { allowsExternalInstallments: true },
  });
  if (!method) throw badRequest("Selecione uma forma de pagamento disponível.");
  return method;
}

function storedCardFee(
  fee: PaymentCardFee | undefined,
): Partial<Pick<PaymentEntry, "cardFeeCents" | "cardFeeBearer">> & { cardFeePct?: number } {
  if (!fee) return {};
  return { cardFeePct: fee.pct, cardFeeCents: fee.feeCents, cardFeeBearer: fee.bearer };
}

function validatedExternalInstallments(requested: number | undefined, allowed: boolean): number {
  const count = requested ?? 1;
  if (!Number.isInteger(count) || count < 1)
    throw badRequest("Informe uma quantidade válida de parcelas no banco.");
  if (count > 1 && !allowed)
    throw badRequest("Esta forma de pagamento não permite parcelamento por terceiros.");
  return count;
}

async function persistAllocations(
  input: Pick<Parameters<typeof persistPayment>[0], "database" | "allocationRows" | "staffUserId">,
  paymentEntryId: string,
): Promise<PaymentAllocationSummary[]> {
  const allocations: PaymentAllocationSummary[] = [];
  for (const allocation of input.allocationRows) {
    allocations.push(
      await input.database.paymentAllocation.create({
        data: {
          paymentEntryId,
          installmentId: allocation.installmentId,
          amountCents: allocation.amountCents,
          receiptId: allocation.receiptId ?? null,
          creditFromId: allocation.creditFromId ?? null,
          ...chosenTerms(allocation.charges),
          createdById: input.staffUserId,
          updatedById: input.staffUserId,
        },
        select: paymentAllocationSelect,
      }),
    );
  }
  return allocations;
}

/** What staff chose, kept even when it had no effect yet: another receipt may change that. */
function chosenTerms(
  charges: ManualCharges | undefined,
): Pick<PaymentAllocation, "grantsPunctuality" | "replacesInterest" | "forgivesCharges"> {
  return {
    grantsPunctuality: charges?.grantPunctualityDiscount === true,
    replacesInterest: (charges?.interestCents ?? charges?.interestPct) !== undefined,
    forgivesCharges: charges?.forgiveCharges === true,
  };
}

/** Its entries are recorded first, in the same transaction and under the installment's lock. */
async function claimEntries(
  database: FinanceDatabase,
  allocations: PaymentAllocationSummary[],
): Promise<void> {
  for (const { id, installmentId } of allocations)
    await database.installmentAdjustment.updateMany({
      where: { installmentId, paymentAllocationId: null, role: { in: RECEIPT_ROLES } },
      data: { paymentAllocationId: id },
    });
}

/** Holds the installments until the end, already without what cancelled receipts left on them. */
export async function lockInstallments(
  database: Pick<FinanceDatabase, "$queryRaw" | "$executeRawUnsafe">,
  installmentIds: string[],
): Promise<void> {
  await database.$queryRaw`
    SELECT id
    FROM "Installment"
    WHERE id = ANY(${installmentIds}::uuid[])
    ORDER BY id
    FOR UPDATE
  `;
  await releaseLeftovers(database, installmentIds);
}

/**
 * Entries written by a version without links get theirs before something depends on them; run under
 * the installments' lock. Returns those whose receipt or negotiation cannot be told for certain.
 */
export async function linkEntries(
  database: Pick<FinanceDatabase, "$queryRawUnsafe">,
  installmentIds: string[],
): Promise<AdjustmentOwners[]> {
  const { pending } = await linkAdjustments(
    (sql, values) => database.$queryRawUnsafe(sql, ...values),
    installmentIds,
  );
  return pending;
}

export async function loadInstallments(
  database: FinanceDatabase,
  installmentIds: string[],
): Promise<LoadedInstallment[]> {
  const installments = await database.installment.findMany({
    where: { id: { in: installmentIds } },
    select: {
      id: true,
      amountCents: true,
      dueDate: true,
      waivedAt: true,
      order: {
        select: {
          payerId: true,
          contract: { select: { payerId: true, punctualityDiscountPct: true } },
          cancelledAt: true,
        },
      },
    },
  });
  const adjustments = await database.installmentAdjustment.findMany({
    where: { installmentId: { in: installmentIds }, deletedAt: null },
    select: { installmentId: true, amountCents: true },
  });
  const allocations = await database.paymentAllocation.findMany({
    where: {
      installmentId: { in: installmentIds },
      deletedAt: null,
      paymentEntry: { deletedAt: null },
    },
    select: {
      installmentId: true,
      amountCents: true,
      reversals: {
        where: { deletedAt: null, reversal: { deletedAt: null } },
        select: { amountCents: true },
      },
    },
  });

  return installments.map((installment) => ({
    ...installment,
    adjustments: adjustments.filter((adjustment) => adjustment.installmentId === installment.id),
    allocations: allocations
      .filter((allocation) => allocation.installmentId === installment.id)
      .map((allocation) => ({
        amountCents:
          allocation.amountCents -
          allocation.reversals.reduce((total, reversal) => total + reversal.amountCents, 0),
      })),
  }));
}

export function calculateRemainingBalanceCents(installment: LoadedInstallment): number {
  const adjustmentTotal = installment.adjustments.reduce(
    (total, adjustment) => total + adjustment.amountCents,
    0,
  );
  const allocatedTotal = installment.allocations.reduce(
    (total, allocation) => total + allocation.amountCents,
    0,
  );

  return installment.amountCents + adjustmentTotal - allocatedTotal;
}
