import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { FinanceInstallmentRow } from "@lazuli/validators";
import { identifiedName } from "~/features/shared/namesake";
import { parseDateBR } from "~/lib/masks";
import { chargeLabel } from "../view-model";
import { receiptFee, type ReceiptFee } from "./card-fee";
import { draftReceipts, type DraftItem, type PaymentDraft, type PreviewRow } from "./draft";
import type { PaymentFormState } from "./logic";

const MILLISECONDS_PER_DAY = 86_400_000;
export type GuidedReceipt = NonNullable<PreviewRow["guidance"]>["receipts"][number];
type PreviewLine = NonNullable<PreviewRow["line"]>;

/** One charge as the form shows it: what was typed over what the server quoted. */
export type PaymentLine = {
  item: DraftItem;
  row: FinanceInstallmentRow;
  label: string;
  student: string;
  quote: PreviewLine["quote"] | undefined;
  interest: PreviewLine["interestDetails"];
  /** What typed fine and interest are measured against. */
  basis: PreviewLine["chargeBasis"] | undefined;
  /** Fine and interest typed for this charge, as the server will record them. */
  manual: PreviewLine["manualCharges"] | undefined;
  /** Punctuality discount granted outside its rule. */
  punctualityGranted: boolean;
  /** Every fine and interest forgiven on this payment. */
  forgivenCents: number;
  /** Date of a negotiation in force that came after the payment. */
  agreementDate: string | undefined;
  later: PreviewLine["later"];
  amount: number | null;
  invalid: boolean;
  error: string | null;
  /** What the refusal asks to cancel before this payment fits. */
  toCancel: GuidedReceipt[];
  overdueDays: number;
};
export type PaymentReceipt = ReturnType<typeof draftReceipts>[number] & {
  payer: string;
  lines: PaymentLine[];
  fee: ReceiptFee | null;
  /** What goes through the card: the fee included when the student bears it. */
  chargedCents: number;
};

type LabelledCharge = Pick<
  FinanceInstallmentRow,
  "description" | "material" | "origin" | "scheduleTotal" | "sequenceNumber" | "terminationRole"
>;
export function positionedChargeLabel(row: LabelledCharge): string {
  const position = row.scheduleTotal > 1 ? `${row.sequenceNumber}/${row.scheduleTotal}` : "";
  const name = row.material?.name ?? chargeLabel(row);
  const separator = row.material || row.description ? " · " : " ";
  return [name, position].filter(Boolean).join(separator);
}

/** Full names, with class and responsible where another student has the same one. */
export function studentNames(row: FinanceInstallmentRow): string {
  return row.beneficiaries.map(identifiedName).join(", ") || row.payer.name;
}

/** Interest this payment really charges: typed interest, zero included, replaces the contract's. */
export function chargedInterestCents(
  line: Pick<PaymentLine, "manual"> & {
    quote: Pick<NonNullable<PaymentLine["quote"]>, "newInterestCents">;
  },
): number {
  const { manual, quote } = line;
  if (!manual) return quote.newInterestCents;
  return manual.interestCents > 0 || manual.replacedInterestCents > 0
    ? manual.interestCents
    : quote.newInterestCents;
}

/** Whole days past the due date on a given date; none without a valid date. */
export function overdueOn(dueDate: string, date: string | null): number {
  if (!date) return 0;
  return Math.max(0, (Date.parse(date) - Date.parse(dueDate)) / MILLISECONDS_PER_DAY);
}

function paymentLine(item: DraftItem, state: PaymentFormState): PaymentLine {
  const preview = state.preview.find((row) => row.installmentId === item.row.installmentId);
  const line = preview?.line ?? undefined;
  const quote = line?.quote;
  return {
    item,
    row: item.row,
    label: positionedChargeLabel(item.row),
    student: studentNames(item.row),
    quote,
    ...quotedCharges(line),
    agreementDate: preview?.agreementDate,
    ...typedAmount(item, quote),
    error: lineError(item, { preview, error: state.error }),
    toCancel: preview?.guidance?.code === "CANCEL_RECEIPTS" ? preview.guidance.receipts : [],
    // On the date of receipt, like the interest, not on the day of registration.
    overdueDays: overdueOn(item.row.dueDate, parseDateBR(state.draft.date)),
  };
}

function quotedCharges(
  line: PreviewRow["line"] | undefined,
): Pick<
  PaymentLine,
  "interest" | "basis" | "manual" | "punctualityGranted" | "forgivenCents" | "later"
> {
  return {
    interest: line?.interestDetails,
    basis: line?.chargeBasis,
    manual: line?.manualCharges,
    punctualityGranted: line?.punctualityGranted ?? false,
    forgivenCents: line?.forgivenChargesCents ?? 0,
    later: line?.later,
  };
}

/** Until somebody types, the field follows the quote; an emptied field is an error, not zero. */
function typedAmount(
  item: DraftItem,
  quote: PaymentLine["quote"],
): Pick<PaymentLine, "amount" | "invalid"> {
  if (item.amount === null) return { amount: null, invalid: true };
  const amount = item.amount ?? quote?.receivedCents ?? null;
  if (amount === null) return { amount, invalid: false };
  const most = quote?.settlementCents ?? Number.POSITIVE_INFINITY;
  return { amount, invalid: amount <= 0 || amount > most };
}

function lineError(
  item: DraftItem,
  input: { preview: PreviewRow | undefined; error: string | null },
): string | null {
  if (input.preview?.error) return input.preview.error;
  // The server names the charge as the form does: "Mensalidade 4/12 de Ana Lima".
  const { row } = item;
  const named =
    input.error?.startsWith(`${chargeLabel(row)} de `) &&
    row.beneficiaries.every((person) => input.error?.includes(person.fullName));
  return named ? copyPt.reviewThisBillAndUpdateThePreview : null;
}

export function paymentReceipts(state: PaymentFormState): PaymentReceipt[] {
  return draftReceipts(state.draft, state.preview).map((receipt) => {
    const items = state.draft.items.filter((item) => item.receiptId === receipt.commandId);
    const times = receipt.externalInstallments ?? 1;
    const fee = receiptFee(receipt, { draft: state.draft, preview: state.preview, times });
    return {
      ...receipt,
      payer: items[0]?.row.payer.name ?? "",
      lines: items.map((item) => paymentLine(item, state)),
      fee,
      chargedCents: fee?.chargedCents ?? receipt.amountCents,
    };
  });
}

/** The receipt a separated charge can go back to; a proof already says what was paid together. */
export function receiptToJoin(
  item: DraftItem,
  { draft, proofs }: { draft: PaymentDraft; proofs: PaymentFormState["proofs"] },
): string | null {
  if (proofs[item.receiptId]?.file) return null;
  const alone = draft.items.filter((other) => other.receiptId === item.receiptId).length === 1;
  const target = draft.items.find(
    (other) =>
      other.receiptId !== item.receiptId &&
      other.row.payer.id === item.row.payer.id &&
      !proofs[other.receiptId]?.file,
  );
  return alone ? (target?.receiptId ?? null) : null;
}

export const isLocked = (state: PaymentFormState): boolean =>
  state.submitting || state.uncertain || state.registered;

export function whoPaid(receipts: PaymentReceipt[]): string {
  const payers = new Map(receipts.map((receipt) => [receipt.payerId, receipt.payer]));
  const [only] = payers.values();
  if (!only) return copyPt.paySearchPaidCharge;
  return payers.size === 1
    ? formatMessage(copyPt.formatPayPayerIs, only)
    : formatMessage(copyPt.formatPayPayers, payers.size);
}
