import type { InstallmentAgreement, Order } from "@lazuli/db";
import type { FinancialTreatmentUndo } from "@lazuli/validators";
import { badRequest, notFound } from "../../trpc/errors.js";
import { linkEntries, lockInstallments } from "./payment-store.js";
import { reconcileLaterFacts } from "./settlement-corrections.js";
import { loadSettlementItems, type SettlementItem } from "./settlement-data.js";
import { netCents } from "./settlement-history.js";
import { dateBR, type FinanceDatabase, moneyBRL, toDateOnlyString } from "./shared.js";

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
    blocker: await undoBlocker(database, { item, agreement }),
  };
}

/**
 * Takes back what the negotiation did to the installment: the due date and the entries it made.
 * Nothing is erased; the agreement stays in the history with who undid it, when and why.
 */
export async function undoTreatment(
  input: UndoInput,
): Promise<{ installmentId: string; undone: boolean }> {
  const { database, values, actor, now } = input;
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

  await database.installmentAdjustment.updateMany({
    where: { id: { in: agreementEntries(item, agreement) } },
    data: { deletedAt: now, updatedById: actor.id },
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
      where: { id: installmentId },
      data: {
        dueDate: agreement.previousDueDate,
        suspendedUntil:
          item.agreements.findLast((row) => row.id !== agreement.id && row.newDueDate)
            ?.newDueDate ?? null,
        updatedById: actor.id,
      },
    });
  await reconcileLaterFacts(database, { installmentIds: [installmentId], staffUserId: actor.id });
  return { installmentId, undone: true };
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
  return paymentBlocker(item, agreement);
}

/** Only receipts worked out with the negotiation in force; one dated before it never used it. */
function paymentBlocker(item: SettlementItem, agreement: Agreement): string | null {
  const receipts = item.allocations
    .map((row) => ({
      date: toDateOnlyString(row.paymentEntry.date),
      recordedAt: +row.paymentEntry.createdAt,
      amountCents: netCents(row),
    }))
    .filter(
      (row) =>
        row.amountCents > 0 &&
        row.recordedAt > +agreement.createdAt &&
        row.date >= toDateOnlyString(agreement.effectiveDate),
    )
    .toSorted((left, right) => left.recordedAt - right.recordedAt);
  const last = receipts.at(-1);
  if (!last) return null;
  const receipt = `${moneyBRL(last.amountCents)} em ${dateBR(last.date)}`;
  return receipts.length === 1
    ? `Depois desta negociação foi registrado um recebimento de ${receipt}. Estorne esse recebimento, desfaça a negociação e registre o pagamento de novo.`
    : `Depois desta negociação foram registrados ${receipts.length} recebimentos, o último de ${receipt}. Estorne-os do mais novo para o mais antigo, desfaça a negociação e registre os pagamentos de novo.`;
}

/** The entries made by one negotiation; it is not undone by halves when one of them is missing. */
function agreementEntries(item: SettlementItem, agreement: Agreement): string[] {
  const entries = item.adjustments.filter((row) => row.agreementId === agreement.id);
  const forgivenCents = entries
    .filter((row) => row.role === "AGREEMENT_FORGIVENESS")
    .reduce((sum, row) => sum - row.amountCents, 0);
  if (forgivenCents !== agreement.reductionCents) throw badRequest(MISSING_ENTRIES);
  return entries.map((row) => row.id);
}
