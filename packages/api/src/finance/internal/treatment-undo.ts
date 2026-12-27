import type { InstallmentAgreement, Order } from "@lazuli/db";
import type { FinancialTreatmentUndo } from "@lazuli/validators";
import { badRequest, notFound } from "../../trpc/errors.js";
import { PaymentGuidanceError, type GuidanceReceipt } from "./payment-guidance.js";
import { linkEntries, lockInstallments } from "./payment-store.js";
import { reconcileLaterFacts } from "./settlement-corrections.js";
import { loadSettlementItems, type SettlementItem } from "./settlement-data.js";
import { listedBalanceCents } from "./settlement-history.js";
import { dateBR, type FinanceDatabase, moneyBRL, toDateOnlyString } from "./shared.js";
import { replayedEntries, replayWithoutAgreement } from "./treatment-replay.js";

type Agreement = SettlementItem["agreements"][number];
type UndoInput = {
  database: FinanceDatabase;
  values: FinancialTreatmentUndo;
  actor: { id: string; name: string };
  now: Date;
};
export type TreatmentUndoOptions = Pick<
  InstallmentAgreement,
  "id" | "reason" | "actorName" | "reductionCents"
> & {
  sequenceNumber: number;
  origin: Order["kind"];
  effectiveDate: string;
  previousDueDate: string;
  newDueDate: string | null;
  /** Why it cannot be undone yet and what to do first; null when it can. */
  blocker: string | null;
  /** The receipts to cancel first, the newest first, when they are what stands in the way. */
  receiptsToCancel: GuidanceReceipt[];
  /** What is owed on the books once undone; null when blocked or only known when undoing. */
  balanceAfterCents: number | null;
};

const MISSING_ENTRIES =
  "Os lançamentos desta negociação não foram encontrados por inteiro. Nada foi alterado; peça ajuda ao suporte.";

/** The negotiation in force on an installment, the only one that can be undone; null without one. */
export async function treatmentUndoOptions(
  database: FinanceDatabase,
  installmentId: string,
): Promise<TreatmentUndoOptions | null> {
  const [item] = await loadSettlementItems(database, [installmentId]);
  const agreement = item && currentAgreement(item);
  if (!agreement) return null;
  const { id, reason, actorName, reductionCents, newDueDate } = agreement;
  const blocker = await undoBlocker(database, { item, agreement });
  return {
    id,
    reason,
    actorName,
    reductionCents,
    sequenceNumber: item.sequenceNumber,
    origin: item.order.kind,
    effectiveDate: toDateOnlyString(agreement.effectiveDate),
    previousDueDate: toDateOnlyString(agreement.previousDueDate),
    newDueDate: newDueDate && toDateOnlyString(newDueDate),
    ...(blocker
      ? { blocker, receiptsToCancel: [], balanceAfterCents: null }
      : outcome(item, agreement)),
  };
}

/**
 * Takes back what the negotiation did to the installment: the due date and the entries it made.
 * Receipts recorded after it stay, worked out again without it, unless one of them no longer fits.
 * Nothing is erased; the agreement stays in the history with who undid it, when and why.
 */
export async function undoTreatment(
  input: UndoInput,
): Promise<{ installmentId: string; undone: boolean }> {
  const { database, values, actor } = input;
  const found = await database.installmentAgreement.findUnique({
    where: { id: values.agreementId },
    select: { installmentId: true },
  });
  if (!found) throw notFound("Negociação não encontrada.");
  const { installmentId } = found;
  await lockInstallments(database, [installmentId]);
  const unlinked = await linkEntries(database, [installmentId]);
  const [item] = await loadSettlementItems(database, [installmentId]);
  const agreement = item?.agreements.find((row) => row.id === values.agreementId);
  // A repeated request finds it already undone and changes nothing.
  if (!item || !agreement) return { installmentId, undone: false };
  const blocker = await undoBlocker(database, { item, agreement });
  if (blocker) throw badRequest(blocker);
  if (unlinked.some((row) => row.owners.includes(agreement.id))) throw badRequest(MISSING_ENTRIES);

  if (!hasAllEntries(item, agreement)) throw badRequest(MISSING_ENTRIES);
  const replay = replayWithoutAgreement(item, agreement);
  if (replay.misfits.length > 0) throw misfitError(replay.misfits);

  await persistUndo(input, { item, agreement, after: replay.item });
  await reconcileLaterFacts(database, { installmentIds: [installmentId], staffUserId: actor.id });
  return { installmentId, undone: true };
}

async function persistUndo(
  { database, values, actor, now }: UndoInput,
  { item, agreement, after }: { item: SettlementItem; agreement: Agreement; after: SettlementItem },
): Promise<void> {
  const { created, removedIds } = replayedEntries(item, after);
  await database.installmentAdjustment.updateMany({
    where: { id: { in: removedIds } },
    data: { deletedAt: now, updatedById: actor.id },
  });
  await database.installmentAdjustment.createMany({
    data: created.map((row) => ({ ...row, createdById: actor.id, updatedById: actor.id })),
  });
  await database.installmentAgreement.update({
    where: { id: agreement.id },
    data: {
      deletedAt: now,
      undoneById: actor.id,
      undoneByName: actor.name,
      undoReason: values.reason,
    },
  });
  if (agreement.newDueDate)
    await database.installment.update({
      where: { id: item.id },
      data: {
        dueDate: agreement.previousDueDate,
        suspendedUntil:
          item.agreements.findLast((row) => row.id !== agreement.id && row.newDueDate)
            ?.newDueDate ?? null,
        updatedById: actor.id,
      },
    });
}

function currentAgreement(item: SettlementItem): Agreement | undefined {
  return item.agreements.toSorted((left, right) => +left.createdAt - +right.createdAt).at(-1);
}

async function undoBlocker(
  database: FinanceDatabase,
  { item, agreement }: { item: SettlementItem; agreement: Agreement },
): Promise<string | null> {
  // A restructure also changed amounts and numbering, which only its own undo restores.
  const restructure = await database.contractRestructure.findUnique({
    where: { commandId: agreement.commandId },
    select: { id: true },
  });
  if (restructure)
    return "Esta negociação faz parte de um remanejamento das parcelas do contrato e não pode ser desfeita por aqui. Se o vencimento precisa mudar, remaneje as parcelas do contrato de novo.";
  return negotiationBlocker(item, agreement);
}

function negotiationBlocker(item: SettlementItem, agreement: Agreement): string | null {
  if (item.deletedAt || item.waivedAt || item.order.cancelledAt || item.order.deletedAt)
    return "Esta parcela não está mais em cobrança; a negociação dela não pode ser desfeita.";
  const current = currentAgreement(item);
  if (current && current.id !== agreement.id)
    return `Desfaça primeiro a negociação mais recente, de ${dateBR(toDateOnlyString(current.effectiveDate))}.`;
  if (agreement.newDueDate && +agreement.newDueDate !== +item.dueDate)
    return "O vencimento desta parcela mudou depois da negociação. Ajuste o vencimento pelo contrato.";
  return null;
}

type Outcome = Pick<TreatmentUndoOptions, "blocker" | "receiptsToCancel" | "balanceAfterCents">;

function outcome(item: SettlementItem, agreement: Agreement): Outcome {
  const unknown = { blocker: null, receiptsToCancel: [], balanceAfterCents: null };
  // Entries from before they were linked get their links, and the final answer, when undoing.
  if (item.adjustments.some((row) => mayBeUnlinked(row)) || !hasAllEntries(item, agreement))
    return unknown;
  const replay = replayWithoutAgreement(item, agreement);
  return replay.misfits.length > 0
    ? { ...unknown, blocker: misfitText(replay.misfits), receiptsToCancel: replay.misfits }
    : { ...unknown, balanceAfterCents: listedBalanceCents(replay.item) };
}

/** Receipts and negotiations never make a correction of the principal: that one has no owner. */
const mayBeUnlinked = (row: SettlementItem["adjustments"][number]): boolean =>
  row.role === null && (row.type !== "CORRECTION" || row.chargeOnly);

function misfitText(receipts: GuidanceReceipt[]): string {
  const named = receipts.map((row) => `${moneyBRL(row.amountCents)} em ${dateBR(row.date)}`);
  return receipts.length === 1
    ? `Sem esta negociação, o recebimento de ${named.join("")} passa do que a parcela deve. Cancele esse recebimento, desfaça a negociação e registre de novo o que couber.`
    : `Sem esta negociação, os recebimentos de ${named.join(" e de ")} passam do que a parcela deve. Cancele-os nessa ordem, desfaça a negociação e registre de novo o que couber.`;
}

const misfitError = (receipts: GuidanceReceipt[]): PaymentGuidanceError =>
  new PaymentGuidanceError(misfitText(receipts), {
    code: "CANCEL_RECEIPTS",
    amountCents: null,
    fitsCents: 0,
    receipts,
  });

/** A negotiation is not undone by halves when one of its entries is missing. */
function hasAllEntries(item: SettlementItem, agreement: Agreement): boolean {
  const forgivenCents = item.adjustments
    .filter((row) => row.agreementId === agreement.id && row.role === "AGREEMENT_FORGIVENESS")
    .reduce((sum, row) => sum - row.amountCents, 0);
  return forgivenCents === agreement.reductionCents;
}
