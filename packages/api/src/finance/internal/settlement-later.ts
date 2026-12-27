import type { ReceiptRefusal } from "@lazuli/domain";
import { PaymentGuidanceError, type GuidanceReceipt } from "./payment-guidance.js";
import type { SettlementItem } from "./settlement-data.js";
import { netCents } from "./settlement-history.js";
import { dateBR, moneyBRL, toDateOnlyString } from "./shared.js";

type Requested = { item: SettlementItem; date: string };
type LeftOver = Extract<ReceiptRefusal, { kind: "LEFT_OVER" }>;

/** Says in the school's words why the payment does not fit, with a way to record what happened. */
export function refusedPayment(input: Requested, refusal: ReceiptRefusal): PaymentGuidanceError {
  if (refusal.kind === "LEFT_OVER") return excess(input, refusal);
  return refusal.kind === "SETTLED"
    ? alreadySettled(input, refusal.receivedCents)
    : nothingOwed(input);
}

/** Receipts still standing on the dates that matter, the newest first: the order they are cancelled in. */
function standingReceipts(
  item: SettlementItem,
  isIncluded: (date: string) => boolean,
): GuidanceReceipt[] {
  return item.allocations
    .toSorted(
      (left, right) =>
        +right.paymentEntry.date - +left.paymentEntry.date ||
        +right.paymentEntry.createdAt - +left.paymentEntry.createdAt,
    )
    .map((row): GuidanceReceipt => ({
      paymentEntryId: row.paymentEntryId,
      paymentAllocationId: row.id,
      amountCents: netCents(row),
      date: toDateOnlyString(row.paymentEntry.date),
    }))
    .filter((row) => row.amountCents > 0 && isIncluded(row.date));
}

const receiptText = (row: GuidanceReceipt): string =>
  `${moneyBRL(row.amountCents)} em ${dateBR(row.date)}`;
const labelOf = ({ item }: Requested): string => `Parcela ${item.sequenceNumber}`;

/**
 * Every way out keeps the real amounts and dates: the part that is left over goes to another
 * installment or back to the family, never to a date or an amount that did not happen.
 */
function excess(
  input: Requested,
  { receivedCents: amountCents, leftOverCents, fitsCents: most, through }: LeftOver,
): PaymentGuidanceError {
  const { item, date } = input;
  const refused = cancelReceipts(input, {
    amountCents,
    leftOverCents,
    fitsCents: most,
    receipts: standingReceipts(item, (day) => day > date),
  });
  if (refused) return refused;
  const label = labelOf(input);
  const reason = `porque o valor da parcela diminuiu até ${dateBR(through)}`;
  return new PaymentGuidanceError(
    most > 0
      ? `${label}: cabem no máximo ${moneyBRL(most)} com a data ${dateBR(date)}, ${reason}. Registre esse valor aqui e os outros ${moneyBRL(amountCents - most)} em outra parcela, com a mesma data.`
      : `${label}: não há saldo para um pagamento em ${dateBR(date)}, ${reason}. Registre-o em outra parcela, com a mesma data.`,
    {
      code: "RECORD_ELSEWHERE",
      amountCents: amountCents - most,
      fitsCents: most,
      receipts: [],
    },
  );
}

/**
 * Nothing was owed on the date any more. On the day of the receipt that settled it, either order is
 * possible, so it is the same case as an earlier payment. After that day, cancelling part of the
 * receipt would charge interest, or lose the discount, to a family that had already settled it.
 */
function alreadySettled(input: Requested, amountCents: number): PaymentGuidanceError {
  const { item, date } = input;
  const refused = cancelReceipts(input, {
    amountCents,
    leftOverCents: amountCents,
    fitsCents: 0,
    receipts: standingReceipts(item, (day) => day >= date),
  });
  if (refused) return refused;
  const [last] = standingReceipts(item, () => true);
  const settled = last
    ? `já foi quitada, com o recebimento de ${receiptText(last)}`
    : `não há saldo para um pagamento em ${dateBR(date)}`;
  return new PaymentGuidanceError(
    `${labelOf(input)}: ${settled}. Se este é outro pagamento, registre os ${moneyBRL(amountCents)} em outra parcela, com a data ${dateBR(date)}.`,
    { code: "RECORD_ELSEWHERE", amountCents, fitsCents: 0, receipts: last ? [last] : [] },
  );
}

/** Null when the receipts do not hold as much as what is left over. */
function cancelReceipts(
  input: Requested,
  found: {
    amountCents: number;
    leftOverCents: number;
    fitsCents: number;
    receipts: GuidanceReceipt[];
  },
): PaymentGuidanceError | null {
  const { leftOverCents, fitsCents, receipts } = found;
  const parts = partsToMove(receipts, leftOverCents);
  if (!parts) return null;
  const date = dateBR(input.date);
  const recorded = parts.map((part) => receiptText(part.receipt)).join(" e de ");
  const when = parts.every((part) => part.receipt.date > input.date) ? " posterior" : "";
  const over = `${labelOf(input)}: com ${moneyBRL(found.amountCents)} em ${date}, sobram ${moneyBRL(leftOverCents)}, porque já há recebimento${when} de ${recorded}.`;
  const refund = "Se o dinheiro voltou para a família, registre uma devolução em vez do estorno.";
  const guidance = {
    code: "CANCEL_RECEIPTS" as const,
    amountCents: leftOverCents,
    fitsCents,
    receipts: parts.map((part) => ({ ...part.receipt, amountCents: part.cents })),
  };
  const [part] = parts;
  if (parts.length === 1 && part)
    return new PaymentGuidanceError(
      `${over} Estorne ${moneyBRL(part.cents)} desse recebimento, registre este pagamento e lance os ${moneyBRL(part.cents)} em outra parcela, com a data ${dateBR(part.receipt.date)}. ${refund}`,
      guidance,
    );
  const steps = parts.map(
    (row) => `${moneyBRL(row.cents)} do recebimento de ${dateBR(row.receipt.date)}`,
  );
  return new PaymentGuidanceError(
    `${over} Estorne ${steps.join(" e ")}, registre este pagamento e lance esses valores em outra parcela, cada um com a sua data. ${refund}`,
    guidance,
  );
}

/** Which part of each receipt to move so that nothing is left over; null when they do not suffice. */
function partsToMove(
  receipts: GuidanceReceipt[],
  leftOverCents: number,
): { receipt: GuidanceReceipt; cents: number }[] | null {
  const parts: { receipt: GuidanceReceipt; cents: number }[] = [];
  let missing = leftOverCents;
  for (const receipt of receipts) {
    if (missing <= 0) break;
    const cents = Math.min(receipt.amountCents, missing);
    parts.push({ receipt, cents });
    missing -= cents;
  }
  return missing > 0 || parts.length === 0 ? null : parts;
}

function nothingOwed(input: Requested): PaymentGuidanceError {
  const { item, date } = input;
  const [last] = standingReceipts(item, (day) => day > date);
  const guidance = { amountCents: null, fitsCents: 0 };
  return last
    ? new PaymentGuidanceError(
        `${labelOf(input)}: já foi quitada, com o recebimento posterior de ${receiptText(last)}. Se houve outro pagamento em ${dateBR(date)}, informe o valor recebido para ver como registrar.`,
        { ...guidance, code: "INFORM_AMOUNT", receipts: [last] },
      )
    : new PaymentGuidanceError(
        `${labelOf(input)}: não há saldo para um pagamento em ${dateBR(date)}, porque o valor da parcela diminuiu depois dessa data. Registre-o em outra parcela, com a mesma data.`,
        { ...guidance, code: "RECORD_ELSEWHERE", receipts: [] },
      );
}
