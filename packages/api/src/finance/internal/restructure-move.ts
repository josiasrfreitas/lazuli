import { keptReason } from "./restructure-shift.js";
import { saoPauloDateOnly } from "@lazuli/domain";
import type { ContractRestructurePreview } from "@lazuli/validators";
import { badRequest, notFound } from "../../trpc/errors.js";
import { adjustedPrincipalCents, reductionLine } from "./contract-renegotiation.js";
import {
  interestCorrection,
  saveInterest,
  withInterest,
  type InterestCorrection,
} from "./restructure-interest.js";
import { loadSettlementItems, type SettlementItem } from "./settlement-data.js";
import { fixedOf, nominalCents } from "./restructure-total.js";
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
  /** Under this change, and out of both amounts; only when there is one. */
  fixedDiscountCents?: number;
  /** Payments are applied again from the new date, so this may change with the date alone. */
  resultingAmountCents: number;
  /** What the agreed amount itself changes; zero when only the date moves. */
  nominalChangeCents: number;
  chargesCents: number;
  resultingChargesCents: number;
  paidCents: number;
  waived: boolean;
  /** Interest and forgiveness on the books that the new terms do not support. */
  postedInterest: InterestCorrection | null;
};

export type RestructureRow = {
  installmentId: string;
  orderId: string;
  sequenceNumber: number;
  dueDate: string;
  /** Agreed principal, without interest or fines, less the discount a payment on time earned. */
  amountCents: number;
  /** Before that discount: what a new installment of the same contract would be worth. */
  nominalCents: number;
  /** The part of the principal still owed: the base every restructure works on. */
  openPrincipalCents: number;
  chargesCents: number;
  paidCents: number;
  waived: boolean;
  /** Set when a shift leaves it where it is. */
  kept: ReturnType<typeof keptReason>;
};
type Amounts = Pick<Move, "amountCents" | "chargesCents" | "paidCents">;

function amounts(item: SettlementItem, clock: Clock): Amounts {
  // A waived installment owes nothing and cannot be quoted, but its agreed value stays on record.
  if (item.waivedAt)
    return { amountCents: adjustedPrincipalCents(item), chargesCents: 0, paidCents: 0 };
  const line = reductionLine(item, clock);
  return {
    amountCents: line.openPrincipalCents,
    chargesCents: line.chargesCents,
    paidCents: line.paidCents,
  };
}

/** A negotiation fixes the date the settlement reads, so the row alone cannot move it. */
function assertDateOpen(item: SettlementItem): void {
  // A waived installment owes nothing, so no settlement reads its date.
  if (!item.waivedAt && item.agreements.length > 0)
    throw badRequest(
      `Parcela ${item.sequenceNumber}: tem negociação registrada. Mude o vencimento em Negociar parcelas ou desfaça a negociação.`,
    );
}

function assertAmountOpen(item: SettlementItem, paidCents: number): void {
  if (item.waivedAt || paidCents > 0)
    throw badRequest(
      `Parcela ${item.sequenceNumber}: com pagamento ou dispensa, só pode mudar de data.`,
    );
}

/**
 * Corrects the row itself and lets the settlement replay payments from the new terms, so the
 * result never depends on how many steps led to it.
 */
export function moveLine(
  operation: MoveOperation,
  input: Clock & { item: SettlementItem; revised: SettlementItem },
): Move {
  const { item, revised, today, now } = input;
  const clock = { today, now };
  const before = amounts(item, clock);
  const dueDate = toDateOnlyString(item.dueDate);
  const { dueDate: resultingDueDate = dueDate, amountCents = before.amountCents } = operation;
  const nominalChangeCents = amountCents - before.amountCents;
  if (resultingDueDate === dueDate && nominalChangeCents === 0)
    throw badRequest(`Altere a data ou o valor da parcela ${item.sequenceNumber}.`);
  if (resultingDueDate !== dueDate) assertDateOpen(item);
  if (nominalChangeCents !== 0) assertAmountOpen(item, before.paidCents);
  const corrected = {
    ...revised,
    dueDate: toDateOnly(resultingDueDate),
    amountCents: item.amountCents + nominalChangeCents,
  };
  if (corrected.amountCents <= 0)
    throw badRequest(
      `Parcela ${item.sequenceNumber}: o valor não cobre as reduções já registradas.`,
    );
  const postedInterest = interestCorrection(corrected);
  const after = amounts(withInterest(corrected, { correction: postedInterest, now }), clock);
  const fixedDiscountCents = fixedOf(item);
  return {
    ...(fixedDiscountCents > 0 && { fixedDiscountCents }),
    installmentId: item.id,
    sequenceNumber: item.sequenceNumber,
    resultingSequenceNumber: item.sequenceNumber,
    dueDate,
    resultingDueDate,
    amountCents: before.amountCents,
    resultingAmountCents: after.amountCents,
    nominalChangeCents,
    chargesCents: before.chargesCents,
    resultingChargesCents: after.chargesCents,
    paidCents: before.paidCents,
    waived: item.waivedAt !== null,
    postedInterest,
  };
}

export type SaveContext = { staffUserId: string; now: Date };

/** Writes the date and amount of one installment; numbering is written with the whole order. */
export async function saveMove(
  database: FinanceDatabase,
  { move, context }: { move: Move; context: SaveContext },
): Promise<void> {
  const { installmentId, resultingDueDate, nominalChangeCents, postedInterest } = move;
  if (postedInterest)
    await saveInterest(database, { installmentId, correction: postedInterest, ...context });
  const dateChanged = resultingDueDate !== move.dueDate;
  await database.installment.update({
    where: { id: installmentId },
    data: {
      ...(dateChanged && { dueDate: toDateOnly(resultingDueDate), overdueD30EmailSentAt: null }),
      ...(nominalChangeCents !== 0 && { amountCents: { increment: nominalChangeCents } }),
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

type RestructureSchedule = {
  rows: RestructureRow[];
  orderId: string | null;
  dueDay: number | null;
  endsOn: string | null;
  /** Taken off every installment on any day, so an open one is worth the monthly amount less it. */
  fixedDiscountCents: number;
  /** Priced by its total: each installment has its own amount, and the terms are in reais. */
  byTotal?: true;
};

/** Tuition as the restructure sees it: open principal, with charges and payments apart. */
export async function restructureSchedule(
  database: FinanceDatabase,
  { contractId, now }: { contractId: string; now: Date },
): Promise<RestructureSchedule> {
  const contract = await database.contract.findFirst({
    where: { id: contractId, deletedAt: null },
    select: {
      endsOn: true,
      fixedDiscountCents: true,
      pricedByTotal: true,
      orders: {
        where: { kind: "TUITION", deletedAt: null, cancelledAt: null },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          dueDay: true,
          installments: { where: { deletedAt: null }, select: { id: true } },
        },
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
      nominalCents: nominalCents(item),
      openPrincipalCents: item.waivedAt ? 0 : line.amountCents,
      chargesCents: line.chargesCents,
      paidCents: line.paidCents,
      waived: item.waivedAt !== null,
      kept: keptReason(item),
    };
  });
  return {
    // Named apart from the rows, so a contract left without installments can still receive one.
    orderId: contract.orders[0]?.id ?? null,
    dueDay: contract.orders[0]?.dueDay ?? null,
    endsOn: contract.endsOn && toDateOnlyString(contract.endsOn),
    fixedDiscountCents: contract.fixedDiscountCents ?? 0,
    ...(contract.pricedByTotal && { byTotal: true }),
    rows: rows.toSorted(
      (left, right) =>
        left.dueDate.localeCompare(right.dueDate) || left.sequenceNumber - right.sequenceNumber,
    ),
  };
}
