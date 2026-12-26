"use client";
import copyPt from "../../i18n/pt";
import { useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { addCalendarMonths, previewMonthlyContract } from "@lazuli/domain";
import { contractBookDueDates, type CreateMonthlyContractInput } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../i18n/format-message";
import { formatBRLFromCents, formatDateOnlyBR, toDateOnlySaoPaulo } from "~/lib/format";
import { maskDateBR, parseDateBR } from "~/lib/masks";
import {
  emptyContractFields,
  contractInputFromFields,
  payerDocumentFields,
  type ContractFields,
} from "~/features/contracts/contract-form-model";
import { setupPlanLabel } from "./contract-setup-model";
import {
  useContractFormState,
  fieldErrors,
  type ContractFormState,
} from "~/features/contracts/new-contract-state";

const CENTS_PER_REAL = 100;
const FULL_SCHOLARSHIP_PERCENT = 100;
const CALENDAR_UTC_HOUR = 12;
const ISO_DATE_LENGTH = 10;
type RenewalTerms = RouterOutputs["finance"]["renewalTerms"];
export type RenewalModel = {
  state: ContractFormState;
  restoreTerms: () => void;
  firstDueDate: string;
  dueError: string;
  confirmation: RenewalConfirmation | null;
  confirmed: boolean;
  confirmationError: boolean;
  confirm: (confirmed: boolean) => void;
  pending: boolean;
  error: string | undefined;
  submit: (event: FormEvent<HTMLFormElement>) => void;
  changeDueDate: (value: string) => void;
};
/** Unusual terms, and the sentence naming the values the person agrees to. */
export type RenewalConfirmation = {
  /** Changes with the warnings or the values, so an earlier confirmation stops counting. */
  key: string;
  warnings: string[];
  limits: string;
  statement: string;
};
type RenewalSubmission =
  | { status: "INVALID_DUE_DATE" }
  | { status: "INVALID"; errors: ReturnType<typeof fieldErrors> }
  | { status: "CONFIRM"; confirmation: RenewalConfirmation }
  | { status: "READY"; values: CreateMonthlyContractInput };
type RenewalDraft = {
  data: RenewalTerms;
  fields: ContractFields;
  commandId: string;
  firstDueDate: string;
};
type RenewalDue = Pick<RenewalModel, "firstDueDate" | "dueError" | "changeDueDate"> & {
  setDueError: Dispatch<SetStateAction<string>>;
};

export function useRenewalModel({
  data,
  onClose,
  onSaved,
}: {
  data: RenewalTerms;
  onClose: () => void;
  onSaved: () => void;
}): RenewalModel {
  const [initial] = useState(() => emptyRenewalFields(data));
  const state = useContractFormState(true, { initialFields: initial, suggestAgreementDate: false });
  const due = useRenewalDueDate();
  const restoreTerms = (): void => restoreRenewalTerms(data, { state, due });
  const draft: RenewalDraft = {
    data,
    fields: state.fields,
    commandId: state.commandId.current,
    firstDueDate: due.firstDueDate,
  };
  const confirmation = renewalConfirmation(draft);
  const [confirmedKey, setConfirmedKey] = useState("");
  const [confirmationError, setConfirmationError] = useState(false);
  const utils = trpc.useUtils();
  const mutation = trpc.finance.createMonthlyContract.useMutation({
    onSuccess: async () => {
      await invalidateRenewal(utils);
      onSaved();
      onClose();
    },
  });
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (mutation.isPending) return;
    const result = renewalSubmission(draft, confirmedKey);
    setConfirmationError(result.status === "CONFIRM");
    if (result.status === "INVALID_DUE_DATE") due.setDueError(copyPt.enterAValidFirstDueDate);
    if (result.status === "INVALID") state.setErrors(result.errors);
    if (result.status === "READY") mutation.mutate(result.values);
  };
  return {
    state,
    restoreTerms,
    ...due,
    confirmation,
    confirmed: confirmation !== null && confirmedKey === confirmation.key,
    confirmationError,
    confirm: (confirmed) => {
      setConfirmedKey(confirmed ? (confirmation?.key ?? "") : "");
      setConfirmationError(false);
    },
    pending: mutation.isPending,
    error: mutation.error?.message,
    submit,
  };
}

export function emptyRenewalFields(data: RenewalTerms): ContractFields {
  return {
    ...emptyContractFields,
    ...renewalPayerFields(data),
    ...carriedBookFields(data),
    materialPayment: "NONE",
    studentId: data.student.id,
    studentName: data.student.fullName,
  };
}

async function invalidateRenewal(utils: ReturnType<typeof trpc.useUtils>): Promise<void> {
  await Promise.all([
    utils.finance.invalidate(),
    utils.semesterOrganization.invalidate(),
    utils.students.invalidate(),
    utils.dashboard.invalidate(),
  ]);
}

function restoreRenewalTerms(
  data: RenewalTerms,
  { state, due }: { state: ContractFormState; due: RenewalDue },
): void {
  const previous = initialRenewalFields(data);
  for (const key of Object.keys(previous) as Array<keyof ContractFields>) {
    const value = previous[key];
    if (!key.startsWith("payer") && !key.startsWith("student") && value !== undefined) {
      state.change(key, value);
    }
  }
  due.changeDueDate(initialDueDate(data, previous.firstDueDate));
  state.setErrors({});
  if (data.material?.missingCount) {
    state.setFieldError("materialStageIds", copyPt.sequenceDoesNotHaveEnoughBooksRemoveEmptySpaces);
  }
}

function useRenewalDueDate(): RenewalDue {
  const [firstDueDate, setFirstDueDate] = useState("");
  const [dueError, setDueError] = useState("");
  return {
    firstDueDate,
    dueError,
    setDueError,
    changeDueDate: (value) => {
      setFirstDueDate(maskDateBR(value));
      setDueError("");
    },
  };
}

export function initialRenewalFields(data: RenewalTerms): ContractFields {
  const next = new Date(`${data.endsOn}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const start = next.toISOString().slice(0, ISO_DATE_LENGTH);
  return {
    ...emptyContractFields,
    ...renewalMaterialFields(data),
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
  };
}

function renewalPayerFields(data: RenewalTerms): Partial<ContractFields> {
  return {
    payerMode: "existing",
    payerId: data.payer.id,
    payerLabel: data.payer.name,
    payerName: data.payer.name,
    ...payerDocumentFields(data.payer),
    payerPhone: data.payer.phone ?? "",
    payerEmail: data.payer.email ?? "",
  };
}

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

/** Books only planned before stay visible even when the person does not reuse the old terms. */
function carriedBookFields(data: RenewalTerms): Partial<ContractFields> {
  const carried = carriedBooks(data);
  if (carried.length === 0) return {};
  return {
    materialBooks: JSON.stringify(carried.map((book) => renewalBook(data, book.stageId))),
  };
}

function renewalMaterialFields(data: RenewalTerms): Partial<ContractFields> {
  const material = data.material;
  if (!material) return { materialPayment: "NONE" };
  return {
    materialBooks: JSON.stringify(material.stageIds.map((stageId) => renewalBook(data, stageId))),
    materialStageIds: material.stageIds.join(","),
    materialCategory: material.category,
    materialPayment: material.payment,
    materialInstallments: String(material.installmentCount),
    materialCardFeeMode: material.cardFeePct === null ? "REFERENCE" : "CUSTOM",
    materialCardFeePct: material.cardFeePct === null ? "" : String(material.cardFeePct),
    materialScholarshipMode: renewalScholarshipMode(material.scholarshipPct),
    materialScholarshipPct: material.scholarshipPct ? String(material.scholarshipPct) : "",
    materialScholarshipAgreement: material.scholarshipAgreement ?? "",
    materialPriceMode: material.priceOverrideCents === null ? "REFERENCE" : "CUSTOM",
    materialCustomPrice:
      material.priceOverrideCents === null
        ? ""
        : (material.priceOverrideCents / CENTS_PER_REAL).toFixed(2),
  };
}

function renewalScholarshipMode(percent: number): ContractFields["scholarshipMode"] {
  if (percent === FULL_SCHOLARSHIP_PERCENT) return "FULL";
  return percent > 0 ? "PARTIAL" : "NONE";
}

function initialDueDate(data: RenewalTerms, firstDueDate: string): string {
  const start = new Date(`${parseDateBR(firstDueDate)}T12:00:00Z`);
  const date = new Date(
    Date.UTC(
      start.getUTCFullYear(),
      start.getUTCMonth(),
      Math.min(
        data.dueDay,
        new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate(),
      ),
      CALENDAR_UTC_HOUR,
    ),
  );
  if (date < start) {
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + 1);
    date.setUTCDate(
      Math.min(
        data.dueDay,
        new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate(),
      ),
    );
  }
  return formatDateOnlyBR(date.toISOString().slice(0, ISO_DATE_LENGTH));
}

function renewalPreview({
  data,
  fields,
  commandId,
  firstDueDate,
}: RenewalDraft): ReturnType<typeof previewMonthlyContract> | null {
  const parsed = contractInputFromFields(fields, commandId, data.id);
  const dueDate = parseDateBR(firstDueDate);
  if (!parsed.success || !dueDate) return null;
  try {
    return previewMonthlyContract({
      ...data.offer,
      ...parsed.data,
      firstDueDate: dueDate,
      bookDueDates: contractBookDueDates(parsed.data),
      punctualityDiscountPct:
        parsed.data.punctualityDiscountPct ?? data.offer.punctualityDiscountPct,
    });
  } catch {
    /* Invalid drafts remain editable until submission. */
    return null;
  }
}

export function renewalConfirmation(draft: RenewalDraft): RenewalConfirmation | null {
  const preview = renewalPreview(draft);
  if (!preview || preview.warnings.length === 0) return null;
  const monthly = formatBRLFromCents(
    Math.round(Number(draft.fields.monthlyAmount.replace(",", ".")) * CENTS_PER_REAL),
  );
  const warnings = preview.warnings.map((warning) => warning.message);
  const statement =
    preview.installments.length === 0
      ? formatMessage(copyPt.formatConfirmRenewalFullScholarship, monthly)
      : formatMessage(
          copyPt.formatConfirmRenewalValues,
          monthly,
          setupPlanLabel(preview),
          formatBRLFromCents(preview.principalAmountCents),
        );
  return {
    key: [...warnings, statement].join(" "),
    warnings,
    limits: formatMessage(
      copyPt.formatMinimumTuitionAndReference,
      formatBRLFromCents(preview.floorCents),
      formatBRLFromCents(draft.data.offer.tuitionCeilingCents),
    ),
    statement,
  };
}

/** What happens when the person finishes: only values already confirmed as shown are sent. */
export function renewalSubmission(draft: RenewalDraft, confirmedKey: string): RenewalSubmission {
  const { data, fields, commandId } = draft;
  const firstDueDate = parseDateBR(draft.firstDueDate);
  if (!firstDueDate) return { status: "INVALID_DUE_DATE" };
  const values = contractInputFromFields(fields, commandId, data.id);
  const preview = renewalPreview(draft);
  if (!values.success || !preview)
    return { status: "INVALID", errors: fieldErrors(values, Boolean(preview)) };
  const confirmation = renewalConfirmation(draft);
  if (confirmation && confirmation.key !== confirmedKey) return { status: "CONFIRM", confirmation };
  return { status: "READY", values: { ...values.data, firstDueDate, renewedFromId: data.id } };
}
