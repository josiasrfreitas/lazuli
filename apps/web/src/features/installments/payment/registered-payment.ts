import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { PaymentOperationInput } from "@lazuli/validators";
import { identifiedName } from "~/features/shared/namesake";
import { formatBRLFromCents as money } from "~/lib/format";
import type { PaymentDraft } from "./draft";

const NAMES_SHOWN = 2;

/** Whose charges were paid and how much, to confirm it out loud. */
export type RegisteredPayment = { names: string[]; amountCents: number };
/** What the next payment of a pile of receipts starts with. */
export type KeptTerms = Pick<PaymentDraft, "date" | "method" | "externalFinancing">;

export function registeredPayment(
  command: PaymentOperationInput,
  draft: PaymentDraft,
): RegisteredPayment {
  const names = draft.items.flatMap(({ row }) =>
    row.beneficiaries.length > 0 ? row.beneficiaries.map(identifiedName) : [row.payer.name],
  );
  return {
    names: [...new Set(names)],
    amountCents: command.receipts.reduce((sum, receipt) => sum + receipt.amountCents, 0),
  };
}

export function registeredMessage({ names, amountCents }: RegisteredPayment): string {
  const shown = names.slice(0, NAMES_SHOWN).join(", ");
  const more = names.length - NAMES_SHOWN;
  return formatMessage(
    copyPt.formatPaymentRegisteredFor,
    more > 0 ? formatMessage(copyPt.formatNamesAndMore, shown, more) : shown,
    money(amountCents),
  );
}
