import { detectPersonDocument, payerCreateInputSchema } from "@lazuli/validators";
import copyPt from "../../../i18n/pt";
import type { LedgerExtras } from "./use-ledger-saving";

export type NewPayer = { name: string; document: string; phone: string; email: string };
export type Payer = {
  /** Empty for someone who is not on record yet. */
  id: string;
  name: string;
  fresh?: NewPayer;
  /** Somebody on record looks the same, and it was said to be another person. */
  another?: true;
};

export const freshPayer = (fresh: NewPayer): Payer => ({ id: "", name: fresh.name, fresh });

function written({
  name,
  document,
  phone,
  email,
}: NewPayer): NonNullable<LedgerExtras["newPayer"]> {
  const detected = document.trim() ? detectPersonDocument(document) : null;
  return {
    name: name.trim(),
    ...(detected && {
      documentType: detected.documentType,
      documentNumber: detected.documentNumber,
    }),
    phone: phone.trim() || undefined,
    email: email.trim() || undefined,
  };
}

/** What is still to be answered about who pays, or null. */
export function payerLacks(payer: Payer | null): string | null {
  if (!payer) return copyPt.chargePayerMissing;
  if (!payer.fresh) return null;
  if (!payer.fresh.name.trim()) return copyPt.ledgerPayerNameMissing;
  const result = payerCreateInputSchema.safeParse(written(payer.fresh));
  return result.success ? null : (result.error.issues[0]?.message ?? copyPt.chargePayerMissing);
}

export function payerExtras(
  payer: Payer | null,
): Pick<LedgerExtras, "payerId" | "newPayer" | "payerIsAnother"> {
  if (!payer) return {};
  if (!payer.fresh) return { payerId: payer.id };
  return { newPayer: written(payer.fresh), ...(payer.another && { payerIsAnother: true }) };
}
