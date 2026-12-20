import copyPt from "../../../i18n/pt";
import { formatBRLFromCents as money } from "~/lib/format";

const CENTS_PER_REAL = 100;
const MAX_PERCENT = 100;
const PERCENT_DIGITS = 4;

/** The financial terms a contract copied from the school rule; mirrors `finance.contractTerms`. */
export type ContractTerms = {
  fixedLateFeeCents: number;
  scholarshipPct: number;
  scholarshipAgreement: string | null;
  interestRatePctMonthly: number | null;
  cancellationFeePct: number | null;
  punctualityDiscountPct: number | null;
  standardPunctualityDiscountPct: number | null;
  maximumDiscountPct: number | null;
  tuitionCeilingCents: number | null;
  baseMonthlyAmountCents: number | null;
  monthlyAmountCents: number | null;
};
export type TermName = keyof ContractTerms;
type NumericTerm = Exclude<TermName, "scholarshipAgreement">;
export type TermForm = Record<TermName, string>;
export type TermErrors = Partial<Record<TermName, string>>;
export type TermField = { name: NumericTerm; label: string; required: boolean };
export type TermChange = { name: TermName; label: string; before: string; after: string };

/** Grouped as staff read a contract: what is charged, what is added when late, the limits. */
export const TERM_GROUPS: readonly { label: string; fields: readonly TermField[] }[] = [
  {
    label: copyPt.contractTermsAmounts,
    fields: [
      {
        name: "baseMonthlyAmountCents",
        label: copyPt.monthlyBeforeTheScholarship,
        required: false,
      },
      { name: "scholarshipPct", label: copyPt.scholarship, required: true },
      { name: "monthlyAmountCents", label: copyPt.tuitionPayment, required: false },
      { name: "punctualityDiscountPct", label: copyPt.punctuality, required: false },
    ],
  },
  {
    label: copyPt.contractTermsCharges,
    fields: [
      { name: "interestRatePctMonthly", label: copyPt.interestPerMonth, required: false },
      { name: "fixedLateFeeCents", label: copyPt.contractTermsLateFee, required: true },
      { name: "cancellationFeePct", label: copyPt.fineOfWithdrawal, required: false },
    ],
  },
  {
    label: copyPt.contractTermsLimits,
    fields: [
      { name: "tuitionCeilingCents", label: copyPt.contractTermsCeiling, required: false },
      { name: "maximumDiscountPct", label: copyPt.maximumDiscount, required: false },
      {
        name: "standardPunctualityDiscountPct",
        label: copyPt.contractTermsStandardPunctuality,
        required: false,
      },
    ],
  },
];

const LABELS: Record<TermName, string> = {
  ...(Object.fromEntries(
    TERM_GROUPS.flatMap((group) => group.fields.map((field) => [field.name, field.label])),
  ) as Record<NumericTerm, string>),
  scholarshipAgreement: copyPt.scholarshipAgreement,
};
const NAMES = Object.keys(LABELS) as TermName[];

export function isMoneyTerm(name: TermName): boolean {
  return name.endsWith("Cents");
}

function fieldText(name: TermName, value: number | string | null): string {
  if (value === null) return "";
  if (typeof value === "string") return value;
  const shown = isMoneyTerm(name) ? (value / CENTS_PER_REAL).toFixed(2) : String(value);
  return shown.replace(".", ",");
}

/** The form starts from what the contract holds today. */
export function termForm(terms: ContractTerms): TermForm {
  return Object.fromEntries(NAMES.map((name) => [name, fieldText(name, terms[name])])) as TermForm;
}

function parseNumber(name: NumericTerm, text: string): number | string {
  const pattern = isMoneyTerm(name) ? /^\d+(?:,\d{1,2})?$/u : /^\d+(?:,\d{1,4})?$/u;
  if (!pattern.test(text)) return copyPt.useANumberLike10Or05;
  const value = Number(text.replace(",", "."));
  if (isMoneyTerm(name)) return Math.round(value * CENTS_PER_REAL);
  return value > MAX_PERCENT ? copyPt.useAPercentageBetween0And100 : value;
}

function parseTerm(
  name: TermName,
  { text, required }: { text: string; required: boolean },
): { value: number | string | null } | { error: string } {
  const trimmed = text.trim().replace(".", ",");
  if (name === "scholarshipAgreement") return { value: trimmed === "" ? null : trimmed };
  if (trimmed === "") return required ? { error: copyPt.enterAValue } : { value: null };
  const parsed = parseNumber(name, trimmed);
  return typeof parsed === "string" ? { error: parsed } : { value: parsed };
}

const REQUIRED = new Set(
  TERM_GROUPS.flatMap((group) => group.fields.filter((field) => field.required)).map(
    (field) => field.name as TermName,
  ),
);

/** Only the terms staff changed go to the preview; the server keeps the rest. */
export function termsPatch(
  before: ContractTerms,
  form: TermForm,
): { patch: Partial<ContractTerms>; errors: TermErrors } {
  const patch: Record<string, number | string | null> = {};
  const errors: TermErrors = {};
  for (const name of NAMES) {
    const parsed = parseTerm(name, { text: form[name], required: REQUIRED.has(name) });
    if ("error" in parsed) errors[name] = parsed.error;
    else if (parsed.value !== before[name]) patch[name] = parsed.value;
  }
  return { patch: patch as Partial<ContractTerms>, errors };
}

/** How a term reads in the preview, with its unit. */
export function formatTerm(name: TermName, value: number | string | null): string {
  if (value === null || value === "") return "—";
  if (typeof value === "string") return value;
  if (isMoneyTerm(name)) return money(value);
  return `${value.toLocaleString("pt-BR", { maximumFractionDigits: PERCENT_DIGITS })}%`;
}

/** Before and after for every term the preview says will change, in form order. */
export function termChanges(before: ContractTerms, after: ContractTerms): TermChange[] {
  return NAMES.filter((name) => before[name] !== after[name]).map((name) => ({
    name,
    label: LABELS[name],
    before: formatTerm(name, before[name]),
    after: formatTerm(name, after[name]),
  }));
}
