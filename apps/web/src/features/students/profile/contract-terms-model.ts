import { priceAfterDiscountCents } from "@lazuli/domain";
import copyPt from "../../../i18n/pt";
import type { RouterOutputs } from "@lazuli/api";
import { contractRestructurePreviewSchema, type ContractTermsPatch } from "@lazuli/validators";
import { formatMessage } from "../../../i18n/format-message";
import { formatBRLFromCents as money } from "~/lib/format";

const CENTS_PER_REAL = 100;
const PERCENT_DIGITS = 4;
const FULL_PERCENT = 100;
const SCHEMA_PROBE_ID = "00000000-0000-4000-8000-000000000000";
const TERM_PATH_INDEX = 3;

/** The financial terms a contract copied from the school rule when it was signed. */
export type RecordedTerms = RouterOutputs["finance"]["contractTerms"];
export type ContractTerms = Omit<
  RecordedTerms,
  // Changed only in the sheet of the contract.
  "fixedDiscountCents" | "pricedByTotal"
>;
export type TermName = keyof ContractTerms;
type NumericTerm = Exclude<TermName, "scholarshipAgreement">;
export type TermForm = Record<TermName, string>;
export type TermErrors = Partial<Record<TermName, string>>;
export type TermField = { name: NumericTerm; label: string };
export type TermChange = { name: TermName; label: string; before: string; after: string };

/** Grouped as staff read a contract: what is charged, what is added when late, the limits. */
export const TERM_GROUPS: readonly {
  label: string;
  hint?: string;
  fields: readonly TermField[];
}[] = [
  {
    label: copyPt.contractTermsAmounts,
    fields: [
      { name: "baseMonthlyAmountCents", label: copyPt.monthlyBeforeTheScholarship },
      { name: "scholarshipPct", label: copyPt.scholarship },
      { name: "punctualityDiscountPct", label: copyPt.contractTermsPunctuality },
    ],
  },
  {
    label: copyPt.contractTermsCharges,
    hint: copyPt.contractTermsScope,
    fields: [
      { name: "interestRatePctMonthly", label: copyPt.contractTermsInterest },
      { name: "fixedLateFeeCents", label: copyPt.contractTermsLateFee },
      { name: "cancellationFeePct", label: copyPt.fineOfWithdrawal },
    ],
  },
  {
    label: copyPt.contractTermsLimits,
    fields: [
      { name: "tuitionCeilingCents", label: copyPt.contractTermsCeiling },
      { name: "maximumDiscountPct", label: copyPt.maximumDiscount },
      { name: "standardPunctualityDiscountPct", label: copyPt.contractTermsStandardPunctuality },
    ],
  },
];

/** The monthly amount and the scholarship over it, which a contract priced by its total has not. */
const OF_MONTHLY: ReadonlySet<TermName> = new Set<TermName>([
  "baseMonthlyAmountCents",
  "scholarshipPct",
]);
export const termGroups = (byTotal: boolean): typeof TERM_GROUPS =>
  byTotal
    ? TERM_GROUPS.map((group) => ({
        ...group,
        fields: group.fields.filter(({ name }) => !OF_MONTHLY.has(name)),
      }))
    : TERM_GROUPS;

const LABELS: Record<TermName, string> = {
  ...(Object.fromEntries(
    TERM_GROUPS.flatMap((group) => group.fields.map((field) => [field.name, field.label])),
  ) as Record<NumericTerm, string>),
  monthlyAmountCents: copyPt.tuitionPayment,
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

/** What staff typed over the old terms, on top of the ones the contract has now. */
export function rebaseTerms(
  form: TermForm,
  { from, to }: { from: ContractTerms; to: ContractTerms },
): TermForm {
  const before = termForm(from);
  const now = termForm(to);
  return Object.fromEntries(
    NAMES.map((name) => [name, form[name] === before[name] ? now[name] : form[name]]),
  ) as TermForm;
}

/** Percentages staff agree on in reais, and the amount each one is a share of. */
const SHARE_OF: Partial<Record<TermName, NumericTerm>> = {
  scholarshipPct: "baseMonthlyAmountCents",
  punctualityDiscountPct: "monthlyAmountCents",
  interestRatePctMonthly: "monthlyAmountCents",
  standardPunctualityDiscountPct: "monthlyAmountCents",
  maximumDiscountPct: "tuitionCeilingCents",
};

/** The amount in cents or the percentage a field holds; null while it is empty or not a number. */
export function termValue(form: TermForm, name: NumericTerm): number | null {
  const parsed = parseNumber(name, form[name].trim().replace(".", ","));
  return "value" in parsed && typeof parsed.value === "number" ? parsed.value : null;
}

/** What the percentage is taken from; null when it can only be read as a percentage. */
export function shareBase(
  form: TermForm,
  { name, fixedDiscountCents }: { name: NumericTerm; fixedDiscountCents: number | null },
): number | null {
  const base = SHARE_OF[name];
  const cents = (base && termValue(form, base)) || 0;
  // The installments are charged already without the fixed discount, and so are their shares.
  const less = base === "monthlyAmountCents" ? (fixedDiscountCents ?? 0) : 0;
  return cents > less ? cents - less : null;
}

/** A percentage in reais, rounded as the server rounds the discount it gives. */
export function shareCents(
  form: TermForm,
  { name, fixedDiscountCents }: { name: NumericTerm; fixedDiscountCents: number | null },
): number | null {
  const base = shareBase(form, { name, fixedDiscountCents });
  const pct = termValue(form, name);
  return base === null || pct === null ? null : base - priceAfterDiscountCents(base, pct);
}

export function withShare(
  form: TermForm,
  {
    name,
    cents,
    fixedDiscountCents,
  }: { name: NumericTerm; cents: number | null; fixedDiscountCents: number | null },
): TermForm {
  const base = shareBase(form, { name, fixedDiscountCents });
  if (cents === null || base === null) return withTerm(form, { name, value: null });
  const pct = Number(((cents / base) * FULL_PERCENT).toFixed(PERCENT_DIGITS));
  return withTerm(form, { name, value: pct });
}

/** Tuition before and after the scholarship move together, as the server works them out. */
export function withTerm(
  form: TermForm,
  { name, value }: { name: NumericTerm; value: number | null },
): TermForm {
  const next = { ...form, [name]: fieldText(name, value) };
  if (name !== "baseMonthlyAmountCents" && name !== "scholarshipPct") return next;
  const base = termValue(next, "baseMonthlyAmountCents");
  const pct = termValue(next, "scholarshipPct") ?? 0;
  if (base === null || pct > FULL_PERCENT) return next;
  const charged = priceAfterDiscountCents(base, pct);
  return { ...next, monthlyAmountCents: fieldText("monthlyAmountCents", charged) };
}

/** A share of what each installment is worth, not of the ceiling of the school. */
export const isOfInstallment = (name: TermName): boolean => SHARE_OF[name] === "monthlyAmountCents";

/** The percentage read beside the amount typed. */
export function shareText(form: TermForm, name: NumericTerm): string {
  const pct = termValue(form, name);
  return pct === null ? copyPt.contractTermsNone : formatTerm(name, pct);
}

type Parsed = { value: number | string | null } | { error: string };

function parseNumber(name: NumericTerm, text: string): Parsed {
  const pattern = isMoneyTerm(name) ? /^\d+(?:,\d{1,2})?$/u : /^\d+(?:,\d{1,4})?$/u;
  if (!pattern.test(text)) return { error: copyPt.useANumberLike10Or05 };
  const value = Number(text.replace(",", "."));
  return { value: isMoneyTerm(name) ? Math.round(value * CENTS_PER_REAL) : value };
}

/** Emptied, these leave the contract without the term, which is not the same as zero. */
export const CLEARABLE: ReadonlySet<TermName> = new Set<TermName>([
  "interestRatePctMonthly",
  "punctualityDiscountPct",
]);

function parseTerm(
  name: TermName,
  { text, before }: { text: string; before: ContractTerms[TermName] },
): Parsed {
  const trimmed = text.trim();
  if (name === "scholarshipAgreement") return { value: trimmed === "" ? null : trimmed };
  if (trimmed === "")
    return before === null || CLEARABLE.has(name) ? { value: null } : { error: copyPt.enterAValue };
  return parseNumber(name, trimmed.replace(".", ","));
}

/** The server's own rules (ranges, positive amounts) checked before asking for a preview. */
function schemaErrors(patch: ContractTermsPatch): TermErrors {
  const parsed = contractRestructurePreviewSchema.safeParse({
    contractId: SCHEMA_PROBE_ID,
    operations: [{ type: "SET_TERMS", terms: patch, scope: "UPCOMING" }],
  });
  const errors: TermErrors = {};
  for (const issue of parsed.success ? [] : parsed.error.issues) {
    const name = issue.path[TERM_PATH_INDEX] as TermName | undefined;
    if (name && !errors[name])
      errors[name] = isMoneyTerm(name)
        ? copyPt.useANumberLike10Or05
        : copyPt.useAPercentageBetween0And100;
  }
  return errors;
}

/** Only the terms staff changed go to the preview; the server keeps the rest. */
export function termsPatch(
  before: ContractTerms,
  form: TermForm,
): { patch: ContractTermsPatch; errors: TermErrors } {
  const patch: Record<string, number | string | null> = {};
  const errors: TermErrors = {};
  for (const name of NAMES) {
    const parsed = parseTerm(name, { text: form[name], before: before[name] });
    if ("error" in parsed) errors[name] = parsed.error;
    else if (parsed.value !== before[name]) patch[name] = parsed.value;
  }
  // The tuition after a scholarship is worked out from the other two, never sent.
  if (termValue(form, "scholarshipPct")) delete patch.monthlyAmountCents;
  const changes = patch as ContractTermsPatch;
  if (Object.keys(changes).length === 0) return { patch: changes, errors };
  return { patch: changes, errors: { ...schemaErrors(changes), ...errors } };
}

type Reach = NonNullable<RouterOutputs["finance"]["previewContractRestructure"]["termsReach"]>;
export type TermsScope = Reach["scope"];

/** Applied to the whole contract, today's terms reach installments that had kept older ones. */
export function scopedPatch(
  { before, patch }: { before: ContractTerms; patch: ContractTermsPatch },
  scope: TermsScope,
): ContractTermsPatch {
  return scope === "ALL" && Object.keys(patch).length === 0
    ? { interestRatePctMonthly: before.interestRatePctMonthly }
    : patch;
}

/** Which overdue installments keep the old terms, or what the new ones change in them. */
export function reachText({ keepingOldTerms, overdue }: Reach): string | null {
  if (keepingOldTerms > 0) return formatMessage(copyPt.formatContractTermsKept, keepingOldTerms);
  if (overdue.count === 0) return null;
  return formatMessage(
    copyPt.formatContractTermsOverdue,
    overdue.count,
    money(overdue.beforeCents),
    money(overdue.afterCents),
  );
}

/** How a term reads in the preview, with its unit. */
export function formatTerm(name: TermName, value: number | string | null): string {
  if (value === null && CLEARABLE.has(name)) return copyPt.contractTermsNone;
  if (value === null || value === "") return "—";
  if (typeof value === "string") return value;
  if (isMoneyTerm(name)) return money(value);
  return `${value.toLocaleString("pt-BR", { maximumFractionDigits: PERCENT_DIGITS })}%`;
}

/** What is agreed for each installment reads in reais, never as a share of their average. */
function inReais(
  terms: ContractTerms,
  { name, fixedDiscountCents }: { name: TermName; fixedDiscountCents: number },
): string {
  if (!isOfInstallment(name) || terms[name] === null) return formatTerm(name, terms[name]);
  const cents = shareCents(termForm(terms), {
    name: name as NumericTerm,
    fixedDiscountCents,
  });
  return cents === null ? formatTerm(name, terms[name]) : money(cents);
}

/** Before and after for every term the preview says will change, in form order. */
export function termChanges({
  before,
  after,
  totalLess,
}: {
  before: ContractTerms;
  after: ContractTerms;
  /** The fixed discount of a contract priced by its total, whose shares read in reais. */
  totalLess?: number | undefined;
}): TermChange[] {
  const read = (terms: ContractTerms, name: TermName): string =>
    totalLess === undefined
      ? formatTerm(name, terms[name])
      : inReais(terms, { name, fixedDiscountCents: totalLess });
  return NAMES.filter((name) => before[name] !== after[name]).map((name) => ({
    name,
    label: LABELS[name],
    before: read(before, name),
    after: read(after, name),
  }));
}

/** The tuition paid on time, when the change takes from the discount it has for that. */
export function onTimeChange(
  { before, after }: { before: ContractTerms; after: ContractTerms },
  fixedDiscountCents: number,
): { before: number; after: number } | null {
  const pctOf = (terms: ContractTerms): number => terms.punctualityDiscountPct ?? 0;
  if (pctOf(after) >= pctOf(before)) return null;
  const priceOf = (terms: ContractTerms): number =>
    priceAfterDiscountCents(
      Math.max(0, (terms.monthlyAmountCents ?? 0) - fixedDiscountCents),
      pctOf(terms),
    );
  const prices = { before: priceOf(before), after: priceOf(after) };
  const says = prices.before > 0 && prices.after > 0 && prices.before !== prices.after;
  return says ? prices : null;
}
