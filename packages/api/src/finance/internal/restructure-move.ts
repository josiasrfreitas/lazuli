import { saoPauloDateOnly } from "@lazuli/domain";
import type { ContractRestructurePreview } from "@lazuli/validators";
import { badRequest, notFound } from "../../trpc/errors.js";
import { adjustedPrincipalCents, reductionLine } from "./contract-renegotiation.js";
import { loadSettlementItems, settlementLine, type SettlementItem } from "./settlement-data.js";
import { toDateOnly, toDateOnlyString, type FinanceDatabase } from "./shared.js";

type Clock = { today: string; now: Date };
type MoveOperation = Extract<ContractRestructurePreview["operations"][number], { type: "MOVE" }>;

/** One installment that keeps its identity, before and after the restructure. */
export type Move = {
  installmentId: string;
  sequenceNumber: number;
  resultingSequenceNumber: number;
  dueDate: string;
  resultingDueDate: string;
  /** Open principal; interest and fines are always reported apart, in `chargesCents`. */
  amountCents: number;
  resultingAmountCents: number;
  chargesCents: number;
  resultingChargesCents: number;
  paidCents: number;
  waived: boolean;
  /** Set when dated facts explain the change; without it the row itself is corrected. */
  history: { postedInterestCents: number; balanceCents: number } | null;
};

export type RestructureRow = {
  installmentId: string;
  orderId: string;
  sequenceNumber: number;
  dueDate: string;
  /** Agreed principal, without interest or fines. */
  amountCents: number;
  /** The part of the principal still owed: the base every restructure works on. */
  openPrincipalCents: number;
  chargesCents: number;
  paidCents: number;
  waived: boolean;
};
type Amounts = Pick<Move, "amountCents" | "chargesCents" | "paidCents"> & {
  newInterestCents: number;
  balanceCents: number;
};

function amounts(item: SettlementItem, clock: Clock): Amounts {
  // A waived installment owes nothing and cannot be quoted, but its agreed value stays on record.
  if (item.waivedAt)
    return {
      amountCents: adjustedPrincipalCents(item),
      chargesCents: 0,
      paidCents: 0,
      newInterestCents: 0,
      balanceCents: 0,
    };
  const line = reductionLine(item, clock);
  return {
    amountCents: line.openPrincipalCents,
    chargesCents: line.chargesCents,
    paidCents: line.paidCents,
    newInterestCents: line.newInterestCents,
    balanceCents: line.balanceCents,
  };
}

function hasFacts(item: SettlementItem): boolean {
  return item.agreements.length + item.allocations.length + item.adjustments.length > 0;
}

/**
 * Dated facts (payments, posted interest, agreements) were settled against the old due date, so
 * they are never recalculated: the change is recorded from today on. Without them the due date is
 * only a term, and the row can be corrected.
 */
function keepsHistory(
  item: SettlementItem,
  change: { dateChanged: boolean; inFuture: boolean; chargesCents: number },
): boolean {
  if (item.waivedAt) return false;
  const facts = hasFacts(item);
  if (facts && change.dateChanged && !change.inFuture)
    throw badRequest(
      `Parcela ${item.sequenceNumber}: já tem pagamento, encargo ou acordo registrado. O novo vencimento deve ser posterior a hoje para preservar esses lançamentos.`,
    );
  if (facts) return true;
  return change.chargesCents > 0 && (change.inFuture || !change.dateChanged);
}

function assertAmountOpen(item: SettlementItem, paidCents: number): void {
  if (item.waivedAt || paidCents > 0)
    throw badRequest(
      `Parcela ${item.sequenceNumber}: com pagamento ou dispensa, só pode mudar de data.`,
    );
}

export function moveLine(operation: MoveOperation, input: Clock & { item: SettlementItem }): Move {
  const { item, today, now } = input;
  const before = amounts(item, { today, now });
  const dueDate = toDateOnlyString(item.dueDate);
  const {
    dueDate: resultingDueDate = dueDate,
    amountCents: resultingAmountCents = before.amountCents,
  } = operation;
  const dateChanged = resultingDueDate !== dueDate;
  const amountChanged = resultingAmountCents !== before.amountCents;
  if (!dateChanged && !amountChanged)
    throw badRequest(`Altere a data ou o valor da parcela ${item.sequenceNumber}.`);
  if (amountChanged) assertAmountOpen(item, before.paidCents);
  const history = keepsHistory(item, {
    dateChanged,
    inFuture: resultingDueDate > today,
    chargesCents: before.chargesCents,
  });
  const corrected = {
    ...item,
    dueDate: toDateOnly(resultingDueDate),
    amountCents: resultingAmountCents,
  };
  return {
    installmentId: item.id,
    sequenceNumber: item.sequenceNumber,
    resultingSequenceNumber: item.sequenceNumber,
    dueDate,
    resultingDueDate,
    amountCents: before.amountCents,
    resultingAmountCents,
    chargesCents: before.chargesCents,
    resultingChargesCents:
      history || item.waivedAt
        ? before.chargesCents
        : settlementLine({ item: corrected, date: today, now }).quote.outstandingChargesCents,
    paidCents: before.paidCents,
    waived: item.waivedAt !== null,
    history: history
      ? { postedInterestCents: before.newInterestCents, balanceCents: before.balanceCents }
      : null,
  };
}

export type SaveContext = {
  staffUserId: string;
  actorName: string;
  commandId: string;
  fingerprint: string;
  reason: string;
  today: string;
};

/** Writes the date and amount of one installment; numbering is written with the whole order. */
export async function saveMove(
  database: FinanceDatabase,
  { move, context }: { move: Move; context: SaveContext },
): Promise<void> {
  const { installmentId, resultingDueDate } = move;
  if (move.history) await recordFacts(database, { move, history: move.history, context });
  const dateChanged = resultingDueDate !== move.dueDate;
  const nominalChanged = !move.history && move.resultingAmountCents !== move.amountCents;
  await database.installment.update({
    where: { id: installmentId },
    data: {
      ...(dateChanged && { dueDate: toDateOnly(resultingDueDate), overdueD30EmailSentAt: null }),
      ...(nominalChanged && { amountCents: move.resultingAmountCents }),
      updatedById: context.staffUserId,
    },
  });
  // A suspended installment stays labelled with the date it is now suspended until.
  if (dateChanged)
    await database.installment.updateMany({
      where: { id: installmentId, suspendedUntil: { not: null } },
      data: { suspendedUntil: toDateOnly(resultingDueDate) },
    });
}

async function recordFacts(
  database: FinanceDatabase,
  input: { move: Move; history: NonNullable<Move["history"]>; context: SaveContext },
): Promise<void> {
  const { move, history, context } = input;
  const { installmentId } = move;
  const effectiveDate = toDateOnly(context.today);
  const author = { createdById: context.staffUserId, updatedById: context.staffUserId };
  // Interest up to today is booked first, so neither the date nor the amount can erase it.
  if (history.postedInterestCents > 0)
    await database.installmentAdjustment.create({
      data: {
        installmentId,
        type: "INTEREST",
        amountCents: history.postedInterestCents,
        effectiveDate,
        reason: "Juros apurados no remanejamento do contrato",
        ...author,
      },
    });
  const deltaCents = move.resultingAmountCents - move.amountCents;
  if (deltaCents !== 0)
    await database.installmentAdjustment.create({
      data: {
        installmentId,
        type: "CORRECTION",
        amountCents: deltaCents,
        effectiveDate,
        reason: `Remanejamento do contrato: ${context.reason}`,
        ...author,
      },
    });
  if (move.resultingDueDate === move.dueDate) return;
  await database.installmentAgreement.create({
    data: {
      installmentId,
      commandId: context.commandId,
      commandFingerprint: context.fingerprint,
      effectiveDate,
      previousDueDate: toDateOnly(move.dueDate),
      newDueDate: toDateOnly(move.resultingDueDate),
      previousChargesCents: move.chargesCents,
      reductionCents: 0,
      previousBalanceCents: history.balanceCents,
      reason: context.reason,
      actorId: context.staffUserId,
      actorName: context.actorName,
    },
  });
}

/** Tuition as the restructure sees it: open principal, with charges and payments apart. */
export async function restructureSchedule(
  database: FinanceDatabase,
  { contractId, now }: { contractId: string; now: Date },
): Promise<{ rows: RestructureRow[] }> {
  const contract = await database.contract.findFirst({
    where: { id: contractId, deletedAt: null },
    select: {
      orders: {
        where: { kind: "TUITION", deletedAt: null, cancelledAt: null },
        select: { installments: { where: { deletedAt: null }, select: { id: true } } },
      },
    },
  });
  if (!contract) throw notFound("Contrato não encontrado.");
  const items = await loadSettlementItems(
    database,
    contract.orders.flatMap((order) => order.installments.map((row) => row.id)),
  );
  const clock = { today: saoPauloDateOnly(now), now };
  const rows = items.map((item) => {
    const line = amounts(item, clock);
    return {
      installmentId: item.id,
      orderId: item.orderId,
      sequenceNumber: item.sequenceNumber,
      dueDate: toDateOnlyString(item.dueDate),
      amountCents: adjustedPrincipalCents(item),
      openPrincipalCents: item.waivedAt ? 0 : line.amountCents,
      chargesCents: line.chargesCents,
      paidCents: line.paidCents,
      waived: item.waivedAt !== null,
    };
  });
  return {
    rows: rows.toSorted(
      (left, right) =>
        left.dueDate.localeCompare(right.dueDate) || left.sequenceNumber - right.sequenceNumber,
    ),
  };
}
