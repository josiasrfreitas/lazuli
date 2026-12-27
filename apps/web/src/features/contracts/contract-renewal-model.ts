import type { RouterOutputs } from "@lazuli/api";
import { addCalendarMonths, shortenedDueDay } from "@lazuli/domain";
import type { CreateMonthlyContractInput } from "@lazuli/validators";
import { formatDateOnlyBR, toDateOnlySaoPaulo } from "~/lib/format";
import { parseDateBR } from "~/lib/masks";
import {
  emptyContractFields,
  contractInputFromFields,
  payerDocumentFields,
  previewContractInput,
  type ContractFields,
} from "~/features/contracts/contract-form-model";
import { contractConfirmation, type ContractConfirmation } from "./contract-confirmation";
import { fieldErrors } from "~/features/contracts/new-contract-state";

const CENTS_PER_REAL = 100;
const FULL_SCHOLARSHIP_PERCENT = 100;
const CALENDAR_UTC_HOUR = 12;
const ISO_DATE_LENGTH = 10;
const FIRST_CONTRACT_MONTHS = 12;
export type RenewalTerms = RouterOutputs["finance"]["renewalTerms"];
export type ContractOffer = RenewalTerms["offer"];
type RenewalSubmission =
  | { status: "INVALID_DUE_DATE" }
  | { status: "INVALID"; errors: ReturnType<typeof fieldErrors> }
  | { status: "CONFIRM"; confirmation: ContractConfirmation }
  | { status: "READY"; values: CreateMonthlyContractInput };
/** Without `id` it is a first contract, on the school's own terms. */
type RenewalDraft = {
  data: { id?: string | undefined; dueDay?: number | undefined; offer: ContractOffer };
  fields: ContractFields;
  commandId: string;
  firstDueDate: string;
};

export function initialRenewalFields(data: RenewalTerms): ContractFields {
  const next = new Date(`${data.endsOn}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const start = next.toISOString().slice(0, ISO_DATE_LENGTH);
  return {
    ...emptyContractFields,
    materialPayment: "NONE",
    studentId: data.student.id,
    studentName: data.student.fullName,
    payerId: data.payer.id,
    payerLabel: data.payer.name,
    payerName: data.payer.name,
    ...payerDocumentFields(data.payer),
    payerPhone: data.payer.phone ?? "",
    payerEmail: data.payer.email ?? "",
    monthlyAmount: (data.baseMonthlyAmountCents / CENTS_PER_REAL).toFixed(2),
    scholarshipMode: renewalScholarshipMode(data.scholarshipPct),
    scholarshipPct: data.scholarshipPct ? String(data.scholarshipPct) : "",
    scholarshipAgreement: data.scholarshipAgreement ?? "",
    agreedOn: formatDateOnlyBR(toDateOnlySaoPaulo(new Date())),
    firstDueDate: formatDateOnlyBR(start),
    endsOn: formatDateOnlyBR(addCalendarMonths(start, data.durationMonths)),
    paymentPlan: data.installmentCount === data.durationMonths ? "common" : "special",
    installmentCount: String(data.installmentCount),
    ...lateFields(data.offer),
  };
}

/** The discount and the late terms arrive written out, so changing one starts from what is there. */
function lateFields(
  offer: ContractOffer,
): Pick<ContractFields, "punctualityDiscountPct" | "fixedLateFee" | "interestRatePct"> {
  return {
    punctualityDiscountPct: percentText(offer.punctualityDiscountPct),
    interestRatePct: percentText(offer.interestRatePctMonthly),
    ...(offer.fixedLateFeeCents === null || offer.fixedLateFeeCents === undefined
      ? {}
      : { fixedLateFee: (offer.fixedLateFeeCents / CENTS_PER_REAL).toFixed(2) }),
  };
}

/** A first contract starts from what the school offers. */
export function firstContractFields({
  student,
  offer,
  startsOn,
}: {
  student: { id: string; fullName: string };
  offer: ContractOffer | null | undefined;
  startsOn: string;
}): ContractFields {
  return {
    ...emptyContractFields,
    materialPayment: "NONE",
    studentId: student.id,
    studentName: student.fullName,
    agreedOn: formatDateOnlyBR(toDateOnlySaoPaulo(new Date())),
    ...firstContractPeriod(startsOn),
    ...(offer
      ? {
          monthlyAmount: (offer.tuitionCeilingCents / CENTS_PER_REAL).toFixed(2),
          ...lateFields(offer),
        }
      : {}),
  };
}

/** One year from the first class. */
export function firstContractPeriod(
  startsOn: string,
): Pick<ContractFields, "firstDueDate" | "endsOn"> {
  return {
    firstDueDate: formatDateOnlyBR(startsOn),
    endsOn: formatDateOnlyBR(addCalendarMonths(startsOn, FIRST_CONTRACT_MONTHS)),
  };
}

/** Blank says the contract goes without the term; zero is written out. */
const percentText = (value: number | null): string =>
  value === null ? "" : String(value).replace(".", ",");

type CarriedBook = NonNullable<RenewalTerms["material"]>["carriedBooks"][number];

/** During a deploy the earlier API may still answer, without this list. */
function carriedBooks(data: RenewalTerms): CarriedBook[] {
  return data.material?.carriedBooks ?? [];
}

type RenewalBook = { stageId: string | null; acquisitionSemester: null; agreedPriceCents?: number };

/**
 * A book to review: the Material step turns it into a receivable, and the contract is refused
 * while any row is still without one. Nothing is charged before the person sees it.
 */
function renewalBook(data: RenewalTerms, stageId: string): RenewalBook {
  const agreed = carriedBooks(data).find((book) => book.stageId === stageId);
  return {
    stageId: stageId || null,
    acquisitionSemester: null,
    ...(agreed?.agreedPriceCents ? { agreedPriceCents: agreed.agreedPriceCents } : {}),
  };
}

/** The books to review, in the shape the Material step edits. */
export function renewalBooks(data: RenewalTerms | null, stageIds: readonly string[]): string {
  return JSON.stringify(
    stageIds.map((stageId) =>
      data ? renewalBook(data, stageId) : { stageId, acquisitionSemester: null },
    ),
  );
}

function renewalScholarshipMode(percent: number): ContractFields["scholarshipMode"] {
  if (percent === FULL_SCHOLARSHIP_PERCENT) return "FULL";
  return percent > 0 ? "PARTIAL" : "NONE";
}

/** The usual due day, on or after a date. */
export function dueOnOrAfter(from: string, dueDay: number): string {
  const start = new Date(`${from}T12:00:00Z`);
  const inMonth = (offset: number): Date => {
    const month = start.getUTCMonth() + offset;
    const lastDay = new Date(Date.UTC(start.getUTCFullYear(), month + 1, 0)).getUTCDate();
    return new Date(
      Date.UTC(start.getUTCFullYear(), month, Math.min(dueDay, lastDay), CALENDAR_UTC_HOUR),
    );
  };
  const date = inMonth(0) < start ? inMonth(1) : inMonth(0);
  return date.toISOString().slice(0, ISO_DATE_LENGTH);
}

/** The terms as they would be sent: the first due date has its own field in this form. */
export function renewalInput(
  draft: RenewalDraft,
): ReturnType<typeof contractInputFromFields> | null {
  const firstDueDate = parseDateBR(draft.firstDueDate);
  if (!firstDueDate) return null;
  // The books are checked against the first due date, so it has to be there from the start.
  const fields = { ...draft.fields, billingFirstDueDate: draft.firstDueDate };
  const parsed = contractInputFromFields(fields, draft.commandId, draft.data.id);
  if (!parsed.success) return parsed;
  // Payments on day 31 go on after a February that ends earlier.
  const agreedDay = draft.data.dueDay;
  const dueDay = agreedDay ? shortenedDueDay(firstDueDate, agreedDay) : undefined;
  return { ...parsed, data: { ...parsed.data, ...(dueDay && { dueDay }) } };
}

/** What happens when the person finishes: only values already confirmed as shown are sent. */
export function renewalSubmission(draft: RenewalDraft, confirmedKey: string): RenewalSubmission {
  const { offer } = draft.data;
  const values = renewalInput(draft);
  if (!values) return { status: "INVALID_DUE_DATE" };
  const preview = previewContractInput(values, offer);
  if (!values.success || !preview)
    return { status: "INVALID", errors: fieldErrors(values, Boolean(preview)) };
  const confirmation = contractConfirmation(values, offer);
  if (confirmation && confirmation.key !== confirmedKey) return { status: "CONFIRM", confirmation };
  return { status: "READY", values: values.data };
}
