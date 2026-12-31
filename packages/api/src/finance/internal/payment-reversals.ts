import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import type { Prisma } from "@lazuli/db";
import { reversedCardFeeCents, saoPauloDateOnly, type CardFeeBearer } from "@lazuli/domain";
import type { financeReversePaymentInputSchema, z } from "@lazuli/validators";

import { lockCreationCommand } from "../../creation-command.js";
import { badRequest, notFound } from "../../trpc/errors.js";
import { loadNamesakes, namedStudent, type NamedStudent } from "../../students/namesakes.js";
import { settleCancellation, settleRefund } from "./payment-cancellation.js";
import { moneyBRL, sortStrings, toDateOnlyString, type FinanceDatabase } from "./shared.js";
import { inLedgerHistory } from "./student-ledger-outside.js";
import {
  reversalConsequences,
  settleReversedTuition,
  type ReversalConsequence,
} from "./termination-reversal.js";

export type ReversePaymentInput = z.infer<typeof financeReversePaymentInputSchema>;
const DATE_ONLY_LENGTH = 10;

type ReversalResult = {
  id: string;
  paymentEntryId: string;
  kind: ReversePaymentInput["kind"];
  amountCents: number;
  /** Tuition of an ended contract: what is owed again and what is not. Null on a replay. */
  endedContract: { chargedAgainCents: number; releasedCents: number } | null;
};

type CardFee = {
  bearer: CardFeeBearer;
  feeCents: number;
  booksCents: number;
  /** Books already returned, before any new reversal. */
  reversedCents: number;
};

type PaymentReversalOptions = {
  paymentEntryId: string;
  date: string;
  payerId: string;
  payerName: string;
  paymentMethodName: string;
  originalAmountCents: number;
  availableAmountCents: number;
  unallocatedAmountCents: number;
  /** The fee goes back with the books it was charged on, in the same proportion. */
  cardFee: CardFee | null;
  allocations: Array<
    ReversalConsequence & {
      id: string;
      installmentId: string;
      sequenceNumber: number;
      dueDate: string;
      /** Whose installment it is: one payment may cover several students of the same payer. */
      students: NamedStudent[];
      kind: ReversalPayment["allocations"][number]["installment"]["order"]["kind"];
      originalAmountCents: number;
      availableAmountCents: number;
    }
  >;
  reversals: Array<
    Omit<
      ReversalPayment["reversals"][number],
      "occurredOn" | "createdAt" | "method" | "createdBy" | "allocations"
    > & {
      occurredOn: string;
      createdAt: string;
      refundMethodName: string | null;
      createdByName: string;
      /** Part of the card fee that went back with this one. */
      cardFeeCents: number;
    }
  >;
};

function fingerprint(input: ReversePaymentInput): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        paymentEntryId: input.paymentEntryId,
        kind: input.kind,
        ...(input.seenAvailableCents === undefined
          ? {}
          : { seenAvailableCents: input.seenAvailableCents }),
        occurredOn: input.occurredOn?.toISOString().slice(0, DATE_ONLY_LENGTH) ?? null,
        ...(input.chargeAgain === undefined ? {} : { chargeAgain: input.chargeAgain }),
        reason: input.reason?.trim() || null,
        refundMethod: input.refundMethod ?? null,
        refundReference: input.refundReference?.trim() || null,
        allocations: input.allocations.toSorted((left, right) =>
          left.paymentAllocationId.localeCompare(right.paymentAllocationId),
        ),
      }),
    )
    .digest("hex");
}

const paymentSelect = {
  id: true,
  date: true,
  payerId: true,
  amountCents: true,
  cardFeeCents: true,
  cardFeeBearer: true,
  paymentMethod: { select: { name: true } },
  payer: { select: { name: true } },
  allocations: {
    where: { deletedAt: null },
    orderBy: { id: "asc" },
    select: {
      id: true,
      amountCents: true,
      installment: {
        select: {
          id: true,
          sequenceNumber: true,
          dueDate: true,
          order: {
            select: {
              kind: true,
              contract: { select: { student: { select: { id: true, fullName: true } } } },
              beneficiaries: {
                where: { deletedAt: null, student: { deletedAt: null } },
                orderBy: { student: { fullName: "asc" } },
                select: { student: { select: { id: true, fullName: true } } },
              },
            },
          },
        },
      },
      reversals: {
        where: { deletedAt: null, reversal: { deletedAt: null } },
        select: { amountCents: true },
      },
    },
  },
  reversals: {
    where: { deletedAt: null },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      commandId: true,
      kind: true,
      occurredOn: true,
      createdAt: true,
      amountCents: true,
      reason: true,
      refundReference: true,
      method: { select: { name: true } },
      createdBy: { select: { name: true } },
      allocations: {
        where: { deletedAt: null },
        select: { paymentAllocationId: true, amountCents: true },
      },
      proofs: {
        where: { deletedAt: null },
        select: { id: true, fileName: true },
      },
    },
  },
} satisfies Prisma.PaymentEntrySelect;
type ReversalPayment = Prisma.PaymentEntryGetPayload<{ select: typeof paymentSelect }>;

async function loadPayment(
  database: FinanceDatabase,
  paymentEntryId: string,
): Promise<ReversalPayment | null> {
  return database.paymentEntry.findFirst({
    where: { id: paymentEntryId, deletedAt: null },
    select: paymentSelect,
  });
}

export async function paymentReversalOptions(
  database: FinanceDatabase,
  paymentEntryId: string,
): Promise<PaymentReversalOptions> {
  const payment = await loadPayment(database, paymentEntryId);
  if (!payment) throw notFound("Recebimento não encontrado.");
  const namesakes = await loadNamesakes(database, {
    studentIds: payment.allocations.flatMap((row) => orderStudents(row).map(({ id }) => id)),
    now: new Date(),
  });
  const lines = payment.allocations.map((allocation) => ({
    id: allocation.id,
    installmentId: allocation.installment.id,
    sequenceNumber: allocation.installment.sequenceNumber,
    dueDate: toDateOnlyString(allocation.installment.dueDate),
    students: orderStudents(allocation).map(({ id, fullName }) =>
      namedStudent({ studentId: id, fullName }, namesakes),
    ),
    kind: allocation.installment.order.kind,
    originalAmountCents: allocation.amountCents,
    availableAmountCents:
      allocation.amountCents -
      allocation.reversals.reduce((total, reversal) => total + reversal.amountCents, 0),
  }));
  const consequences = await reversalConsequences(database, lines);
  const allocations = lines.map((line) => ({ ...line, ...consequences.get(line.id)! }));
  const fees = reversedFees(payment);
  const reversedCents = payment.reversals.reduce(
    (total, reversal) => total + reversal.amountCents,
    0,
  );
  const availableAmountCents = payment.amountCents - reversedCents;
  const unallocatedAmountCents =
    availableAmountCents -
    allocations.reduce((total, allocation) => total + allocation.availableAmountCents, 0);
  return {
    paymentEntryId: payment.id,
    date: toDateOnlyString(payment.date),
    payerId: payment.payerId,
    payerName: payment.payer.name,
    paymentMethodName: payment.paymentMethod.name,
    originalAmountCents: payment.amountCents,
    availableAmountCents,
    unallocatedAmountCents,
    cardFee: standingCardFee(payment),
    allocations,
    reversals: payment.reversals.map(({ method, createdBy, allocations: _lines, ...reversal }) => ({
      ...reversal,
      occurredOn: toDateOnlyString(reversal.occurredOn),
      createdAt: reversal.createdAt.toISOString(),
      refundMethodName: method?.name ?? null,
      createdByName: createdBy.name,
      cardFeeCents: fees.get(reversal.id) ?? 0,
    })),
  };
}

function orderStudents(
  allocation: ReversalPayment["allocations"][number],
): { id: string; fullName: string }[] {
  const { contract, beneficiaries } = allocation.installment.order;
  const students = beneficiaries.map(({ student }) => student);
  if (contract) students.push(contract.student);
  return [...new Map(students.map((student) => [student.id, student])).values()];
}

function standingCardFee(payment: ReversalPayment): CardFee | null {
  if (payment.cardFeeBearer === null) return null;
  const books = payment.allocations.filter((row) => row.installment.order.kind === "MATERIAL");
  return {
    bearer: payment.cardFeeBearer,
    feeCents: payment.cardFeeCents,
    booksCents: books.reduce((sum, row) => sum + row.amountCents, 0),
    reversedCents: books
      .flatMap((row) => row.reversals)
      .reduce((sum, row) => sum + row.amountCents, 0),
  };
}

/** Each reversal took what was missing up to the share of everything returned by then. */
function reversedFees(payment: ReversalPayment): Map<string, number> {
  const fee = standingCardFee(payment);
  if (!fee) return new Map();
  const books = new Set(
    payment.allocations
      .filter((row) => row.installment.order.kind === "MATERIAL")
      .map((row) => row.id),
  );
  const fees = new Map<string, number>();
  let before = 0;
  for (const reversal of payment.reversals.toReversed()) {
    const after = reversal.allocations
      .filter((row) => books.has(row.paymentAllocationId))
      .reduce((sum, row) => sum + row.amountCents, before);
    fees.set(
      reversal.id,
      reversedCardFeeCents({ ...fee, reversedCents: after }) -
        reversedCardFeeCents({ ...fee, reversedCents: before }),
    );
    before = after;
  }
  return fees;
}

export async function reversePayment(input: {
  database: FinanceDatabase;
  values: ReversePaymentInput;
  staffUserId: string;
  now: Date;
}): Promise<ReversalResult> {
  const { database, values } = input;
  // The same command sent twice waits here for the first one, and then answers with its result.
  await lockCreationCommand(database, values.commandId);
  const existing = await database.paymentReversal.findUnique({
    where: { commandId: values.commandId },
  });
  if (existing) return existingResult(existing, values);
  const reversed = new Set(values.allocations.map((row) => row.paymentAllocationId));
  const paid = await database.paymentAllocation.findMany({
    where: { id: { in: [...reversed] }, paymentEntryId: values.paymentEntryId, deletedAt: null },
    select: { installmentId: true },
  });
  const change = {
    database,
    studentId: values.studentId,
    installmentIds: sortStrings(paid.map(({ installmentId }) => installmentId)),
    actorId: input.staffUserId,
    now: input.now,
    text: (what: string): string => reversalSentence(values, what),
  };
  // The student and the contracts are held first, as in every other change: a termination in progress
  // finishes before the money goes back, and nobody waits for the payment holding what it needs.
  return inLedgerHistory(change, async () => {
    await database.$queryRaw`
      SELECT id FROM "PaymentEntry" WHERE id = ${values.paymentEntryId}::uuid FOR UPDATE
    `;
    return reverseHeld(input, reversed);
  });
}

function reversalSentence(
  { kind, allocations, reason }: ReversePaymentInput,
  what: string,
): string {
  const cents = moneyBRL(allocations.reduce((sum, { amountCents }) => sum + amountCents, 0));
  const did = kind === "REFUND" ? "Dinheiro devolvido" : "Recebimento cancelado";
  return `${did}: ${cents}, ${what}${reason?.trim() ? `. Motivo: ${reason.trim()}` : ""}`;
}

async function reverseHeld(
  input: { database: FinanceDatabase; values: ReversePaymentInput; staffUserId: string; now: Date },
  reversed: ReadonlySet<string>,
): Promise<ReversalResult> {
  const { database, values } = input;
  const payment = await paymentReversalOptions(database, values.paymentEntryId);
  assertStillSeen(values, payment);
  const amountCents = values.allocations.reduce((total, row) => total + row.amountCents, 0);
  assertAvailableAllocations({ values, payment, amountCents });
  await validateRefundMethod(database, values);
  const occurredOn = reversalDate({ values, paymentDate: payment.date, now: input.now });
  const reversal = await database.paymentReversal.create({
    data: {
      commandId: values.commandId,
      commandFingerprint: fingerprint(values),
      paymentEntryId: values.paymentEntryId,
      kind: values.kind,
      occurredOn,
      amountCents,
      reason: values.reason?.trim() || null,
      refundMethod: values.kind === "REFUND" ? (values.refundMethod ?? null) : null,
      refundReference: values.kind === "REFUND" ? values.refundReference?.trim() || null : null,
      createdById: input.staffUserId,
      allocations: {
        create: values.allocations.map((row) => ({
          paymentAllocationId: row.paymentAllocationId,
          amountCents: row.amountCents,
        })),
      },
    },
    select: { id: true, paymentEntryId: true, kind: true, amountCents: true },
  });
  const installmentIds = payment.allocations
    .filter((row) => reversed.has(row.id))
    .map((row) => row.installmentId);
  const settle = values.kind === "CANCELLATION" ? settleCancellation : settleRefund;
  await settle(database, {
    installmentIds,
    paymentAllocationIds: [...reversed],
    staffUserId: input.staffUserId,
  });
  return { ...reversal, endedContract: await settleReversedTuition(input) };
}

/** Another return changes the balance and the share of the fee that was shown. */
function assertStillSeen(values: ReversePaymentInput, payment: PaymentReversalOptions): void {
  const { seenAvailableCents } = values;
  if (seenAvailableCents === undefined)
    throw new TRPCError({
      code: "CONFLICT",
      message: "Atualize a página, confira os valores deste recebimento e confirme de novo.",
    });
  if (seenAvailableCents === payment.availableAmountCents) return;
  throw new TRPCError({
    code: "CONFLICT",
    message: "Este recebimento mudou em outra tela. Confira os valores e confirme de novo.",
  });
}

function assertAvailableAllocations(input: {
  values: ReversePaymentInput;
  payment: PaymentReversalOptions;
  amountCents: number;
}): void {
  const { values, payment, amountCents } = input;
  if (amountCents > payment.availableAmountCents)
    throw badRequest("O valor supera o saldo disponível deste recebimento.");
  const allocationById = new Map(payment.allocations.map((row) => [row.id, row]));
  for (const row of values.allocations) {
    const allocation = allocationById.get(row.paymentAllocationId);
    if (!allocation || row.amountCents > allocation.availableAmountCents)
      throw badRequest("Uma das parcelas não possui esse valor disponível para reversão.");
    if (values.chargeAgain === false && !allocation.mayForgive)
      throw badRequest("Só dá para não cobrar mensalidade já vencida de um contrato encerrado.");
  }
}

async function validateRefundMethod(
  database: FinanceDatabase,
  values: ReversePaymentInput,
): Promise<void> {
  if (values.kind !== "REFUND") return;
  if (!values.refundMethod) throw badRequest("Informe a forma usada na devolução.");
  const method = await database.paymentMethod.findFirst({
    where: { code: values.refundMethod, active: true, deletedAt: null },
    select: { code: true },
  });
  if (!method) throw badRequest("Selecione uma forma de devolução disponível.");
}

function reversalDate(input: {
  values: ReversePaymentInput;
  paymentDate: string;
  now: Date;
}): Date {
  const { values, paymentDate, now } = input;
  const today = saoPauloDateOnly(now);
  const occurredOn =
    values.kind === "CANCELLATION" ? new Date(`${today}T00:00:00.000Z`) : values.occurredOn;
  if (!occurredOn) throw badRequest("Informe a data da devolução.");
  if (toDateOnlyString(occurredOn) > today)
    throw badRequest("A data da devolução não pode estar no futuro.");
  if (values.kind === "REFUND" && toDateOnlyString(occurredOn) < paymentDate)
    throw badRequest("A devolução não pode anteceder o recebimento.");
  return occurredOn;
}

function existingResult(
  existing: {
    id: string;
    paymentEntryId: string;
    kind: ReversePaymentInput["kind"];
    amountCents: number;
    commandFingerprint: string;
  },
  values: ReversePaymentInput,
): ReversalResult {
  if (existing.commandFingerprint !== fingerprint(values))
    throw new TRPCError({
      code: "CONFLICT",
      message: "Esta operação já foi usada com outros dados.",
    });
  return {
    id: existing.id,
    paymentEntryId: existing.paymentEntryId,
    kind: existing.kind,
    amountCents: existing.amountCents,
    endedContract: null,
  };
}
