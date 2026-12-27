"use client";
import copyPt from "../../i18n/pt";
import { useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { addCalendarMonths, shortenedDueDay } from "@lazuli/domain";
import type { CreateMonthlyContractInput } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";
import { formatDateOnlyBR, toDateOnlySaoPaulo } from "~/lib/format";
import { maskDateBR, parseDateBR } from "~/lib/masks";
import {
  emptyContractFields,
  contractInputFromFields,
  payerDocumentFields,
  previewContractInput,
  type ContractFields,
} from "~/features/contracts/contract-form-model";
import {
  contractConfirmation,
  useConfirmedTerms,
  type ConfirmedTerms,
  type ContractConfirmation,
} from "./contract-confirmation";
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
  confirmation: ContractConfirmation | null;
  terms: ConfirmedTerms;
  pending: boolean;
  error: string | undefined;
  submit: (event: FormEvent<HTMLFormElement>) => void;
  changeDueDate: (value: string) => void;
};
type RenewalSubmission =
  | { status: "INVALID_DUE_DATE" }
  | { status: "INVALID"; errors: ReturnType<typeof fieldErrors> }
  | { status: "CONFIRM"; confirmation: ContractConfirmation }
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
  const due = useRenewalDueDate(data);
  const restoreTerms = (): void => restoreRenewalTerms(data, { state, due });
  const draft: RenewalDraft = {
    data,
    fields: state.fields,
    commandId: state.commandId.current,
    firstDueDate: due.firstDueDate,
  };
  const confirmation = contractConfirmation(renewalInput(draft), data.offer);
  const terms = useConfirmedTerms();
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
    const result = renewalSubmission(draft, terms.confirmedKey);
    if (result.status === "CONFIRM") terms.ask(result.confirmation.key);
    if (result.status === "INVALID_DUE_DATE") due.setDueError(copyPt.enterAValidFirstDueDate);
    if (result.status === "INVALID") state.setErrors(result.errors);
    if (result.status === "READY") mutation.mutate(result.values);
  };
  return {
    state,
    restoreTerms,
    ...due,
    confirmation,
    terms,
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

/** Suggested once, when the renewal opens. Only this field and the previous terms change it. */
function useRenewalDueDate(data: RenewalTerms): RenewalDue {
  const [firstDueDate, setFirstDueDate] = useState(() =>
    initialDueDate(data, initialRenewalFields(data).firstDueDate),
  );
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

/** The terms as they would be sent: the first due date has its own field in this form. */
function renewalInput(draft: RenewalDraft): ReturnType<typeof contractInputFromFields> | null {
  const firstDueDate = parseDateBR(draft.firstDueDate);
  if (!firstDueDate) return null;
  // The books are checked against the first due date, so it has to be there from the start.
  const fields = { ...draft.fields, billingFirstDueDate: draft.firstDueDate };
  const parsed = contractInputFromFields(fields, draft.commandId, draft.data.id);
  if (!parsed.success) return parsed;
  // Payments on day 31 go on after a February that ends earlier.
  const dueDay = shortenedDueDay(firstDueDate, draft.data.dueDay);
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
