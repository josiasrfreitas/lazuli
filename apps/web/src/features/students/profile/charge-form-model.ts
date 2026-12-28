import type { RouterOutputs } from "@lazuli/api";
import { splitPrincipal } from "@lazuli/domain";
import { detectPersonDocument, type FinanceInstallmentRow } from "@lazuli/validators";
import { formatBRLFromCents as money } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { StudentProfile } from "./logic";

type Person = Pick<
  NonNullable<StudentProfile["guardian"]>,
  "fullName" | "documentType" | "documentNumber" | "phone" | "email"
>;
type Payer = RouterOutputs["finance"]["searchContractParties"]["payers"][number];

export type ChargeKind = "ENROLLMENT_FEE" | "MATERIAL" | "OTHER";
export type ChargeDraft = {
  description: string;
  cents: number | null;
  count: number;
  firstDueDate: string;
};
export type ChargeErrors = Partial<Record<"description" | "cents" | "count", string>>;

/** Only an ad hoc charge needs a name; a fee and a book already say what they are. */
export function chargeErrors(
  draft: ChargeDraft,
  kind: FinanceInstallmentRow["origin"],
): ChargeErrors {
  return {
    ...(kind === "OTHER" && !draft.description.trim() && { description: copyPt.chargeWhatMissing }),
    ...(!draft.cents && { cents: copyPt.enterAValue }),
  };
}

/** "3 parcelas de R$ 100,00": the split the server will do with a total. */
export function installmentsText({ cents, count }: ChargeDraft): string {
  if (!cents || count < 2 || cents < count) return "";
  const parts = splitPrincipal(cents, count);
  const [first] = parts;
  return formatMessage(
    parts.every((part) => part === first)
      ? copyPt.formatInstallmentsOf2
      : copyPt.formatChargeEachUneven,
    count,
    money(first!),
  );
}

export function chargeValues(draft: ChargeDraft): {
  principalAmountCents: number;
  installmentCount: number;
  firstDueDate: string;
} {
  return {
    principalAmountCents: draft.cents ?? 0,
    installmentCount: draft.count,
    firstDueDate: draft.firstDueDate,
  };
}

/** A charge of several installments is edited as a whole, from all of its rows. */
export function draftFromRows(rows: readonly FinanceInstallmentRow[]): ChargeDraft {
  const ordered = rows.toSorted((left, right) => left.sequenceNumber - right.sequenceNumber);
  const [first] = ordered;
  return {
    description: first?.description ?? "",
    cents: ordered.reduce((sum, row) => sum + row.originalAmountCents, 0),
    count: Math.max(1, ordered.length),
    firstDueDate: first?.dueDate ?? "",
  };
}

export type PayerChoice =
  | { mode: "existing"; payerId: string; name: string }
  | {
      mode: "create";
      name: string;
      documentType: "CPF" | "RG";
      documentNumber: string;
      phone?: string;
      email?: string;
    };

/** Who pays for the student in the record: the guardian when there is one. */
export function recordPerson(profile: StudentProfile | undefined): Person | null {
  return profile ? (profile.guardian ?? profile.contact) : null;
}
export function hasContact({ phone, email }: Pick<Person, "phone" | "email">): boolean {
  return Boolean(phone?.trim() || email?.trim());
}
const isAccepted = (type: string | null | undefined): type is "CPF" | "RG" =>
  type === "CPF" || type === "RG";
/** The record's document, or the one typed in the charge when the record has none. */
export function recordDocument(
  profile: StudentProfile | undefined,
  typed: string,
): Pick<Extract<PayerChoice, { mode: "create" }>, "documentType" | "documentNumber"> | null {
  const person = recordPerson(profile);
  const written = person?.documentNumber?.trim();
  if (written && isAccepted(person?.documentType))
    return { documentType: person.documentType, documentNumber: written };
  const { documentType, documentNumber } = detectPersonDocument(typed);
  return documentNumber && isAccepted(documentType) ? { documentType, documentNumber } : null;
}

const digits = (value: string | null): string => value?.replaceAll(/\W/gu, "").toLowerCase() ?? "";

/** The person of the record as payer: the one already registered, or a new one from the record. */
export function payerFromRecord(
  profile: StudentProfile | undefined,
  { payers, typed = "" }: { payers: readonly Payer[]; typed?: string },
): PayerChoice | null {
  const person = recordPerson(profile);
  const document = recordDocument(profile, typed);
  if (!person || !document) return null;
  const known = payers.find((payer) => digits(payer.document) === digits(document.documentNumber));
  if (known) return { mode: "existing", payerId: known.id, name: known.name };
  if (!hasContact(person)) return null;
  const { phone, email, fullName } = person;
  return {
    mode: "create",
    name: fullName,
    ...document,
    ...(phone?.trim() && { phone }),
    ...(email?.trim() && { email }),
  };
}

export function payerInput(
  payer: PayerChoice,
): { mode: "existing"; payerId: string } | Extract<PayerChoice, { mode: "create" }> {
  return payer.mode === "existing" ? { mode: "existing", payerId: payer.payerId } : payer;
}
