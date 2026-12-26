import copyPt from "../../../i18n/pt";
import { useState } from "react";
import type { RouterInputs, RouterOutputs } from "@lazuli/api";
import {
  studentStatusAfterTermination,
  terminationSettlement,
  type TerminationSettlement,
} from "@lazuli/domain";
import {
  contractTerminationConfirmSchema,
  MAX_TERMINATION_FEE_PERCENT,
  STUDENT_STATUS_LABELS,
  studentStatusSchema,
  type ContractTerminationKind,
} from "@lazuli/validators";
import { formatDateOnlyBR } from "~/lib/format";
import { parseDateBR } from "~/lib/masks";
import { formatMessage } from "../../../i18n/format-message";

export type TerminationPreview = RouterOutputs["finance"]["previewTermination"];
export type TerminationInput = RouterInputs["finance"]["confirmTermination"];
export type TerminationErrors = Partial<
  Record<"effectiveDate" | "fee" | "charges" | "dueDate" | "enrollment" | "reason", string>
>;

export type TerminationDraft = {
  commandId: string;
  kind: ContractTerminationKind;
  /** Typed dates, `dd/mm/aaaa`. */
  effectiveDate: string;
  dueDate: string;
  waivedIds: string[];
  fee: string;
  /** Undefined follows the installments still charged. */
  charges: number | null | undefined;
  enrollmentIds: string[];
  reason: string;
};

export function terminationDraft(
  preview: TerminationPreview,
  kind: ContractTerminationKind = "WITHDRAWAL",
): Omit<TerminationDraft, "commandId"> {
  return {
    kind,
    effectiveDate: formatDateOnlyBR(preview.today),
    dueDate: formatDateOnlyBR(preview.today),
    waivedIds: [],
    fee: defaultFee(preview, kind),
    charges: undefined,
    enrollmentIds: preview.enrollments.filter((row) => !row.scheduledChanges).map((row) => row.id),
    reason: "",
  };
}

/** A pause is not a breach of the contract, so it starts without the fee. */
export function defaultFee(preview: TerminationPreview, kind: ContractTerminationKind): string {
  return kind === "PAUSE" ? "0" : String(preview.defaultFeePct).replace(".", ",");
}

export type TerminationState = {
  draft: TerminationDraft;
  change: (next: Partial<TerminationDraft>) => void;
  errors: TerminationErrors;
  setErrors: (errors: TerminationErrors) => void;
  review: boolean;
  setReview: (review: boolean) => void;
  acknowledged: boolean;
  setAcknowledged: (acknowledged: boolean) => void;
  confirmationName: string;
  setConfirmationName: (name: string) => void;
};

export function useTerminationState(
  preview: TerminationPreview,
  kind: ContractTerminationKind | undefined,
): TerminationState {
  const [draft, setDraft] = useState<TerminationDraft>(() => ({
    commandId: crypto.randomUUID(),
    ...terminationDraft(preview, kind),
  }));
  const [errors, setErrors] = useState<TerminationErrors>({});
  const [review, setReview] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [confirmationName, setConfirmationName] = useState("");
  return {
    draft,
    change: (next) => {
      setDraft((current) => ({ ...current, ...next }));
      setErrors({});
    },
    errors,
    setErrors,
    review,
    setReview: (next) => {
      setReview(next);
      setAcknowledged(false);
      setConfirmationName("");
    },
    acknowledged,
    setAcknowledged,
    confirmationName,
    setConfirmationName,
  };
}

type OverdueLine = TerminationPreview["lines"][number] & { charged: boolean };
export type TerminationAmounts = {
  /** The typed date, or today while it is incomplete, so the figures never blink. */
  effectiveDate: string;
  validDate: boolean;
  feePct: number;
  validFee: boolean;
  chargesCents: number;
  overdue: OverdueLine[];
  settlement: TerminationSettlement;
};

export function terminationAmounts(
  preview: TerminationPreview,
  draft: TerminationDraft,
): TerminationAmounts {
  const typed = parseDateBR(draft.effectiveDate);
  const validDate =
    typed !== null && typed >= preview.earliestEffectiveDate && typed <= preview.today;
  const effectiveDate = validDate ? typed : preview.today;
  const typedFee = draft.fee.trim() === "" ? Number.NaN : Number(draft.fee.replace(",", "."));
  const validFee = typedFee >= 0 && typedFee <= MAX_TERMINATION_FEE_PERCENT;
  const feePct = validFee ? typedFee : 0;
  const terms = { effectiveDate, waivedIds: draft.waivedIds, feePct };
  const { keptChargesCents } = terminationSettlement(preview.lines, {
    ...terms,
    retainedChargesCents: 0,
  });
  const chargesCents = draft.charges === undefined ? keptChargesCents : (draft.charges ?? 0);
  const settlement = terminationSettlement(preview.lines, {
    ...terms,
    retainedChargesCents: chargesCents,
  });
  return {
    effectiveDate,
    validDate,
    feePct,
    validFee,
    chargesCents,
    overdue: preview.lines
      .filter((line) => settlement.overdueIds.includes(line.id))
      .toSorted((left, right) => left.dueDate.localeCompare(right.dueDate))
      .map((line) => ({ ...line, charged: !draft.waivedIds.includes(line.id) })),
    settlement,
  };
}

/** What the reader needs to know before confirming: whether the student leaves with the contract. */
export function terminationStatusText(
  preview: TerminationPreview,
  draft: Pick<TerminationDraft, "kind" | "enrollmentIds">,
): string {
  const enrollmentsKept = preview.enrollments.length - draft.enrollmentIds.length;
  const next = studentStatusAfterTermination(preview.student, {
    kind: draft.kind,
    enrollmentsKept,
  });
  if (next) return formatMessage(copyPt.terminationFormatStatusChange, STUDENT_STATUS_LABELS[next]);
  const current = STUDENT_STATUS_LABELS[studentStatusSchema.parse(preview.student.status)];
  let pattern = copyPt.terminationFormatStatusKept;
  if (preview.student.otherContract) pattern = copyPt.terminationFormatStatusOtherContract;
  else if (preview.student.upcomingEnrollments > 0)
    pattern = copyPt.terminationFormatStatusUpcoming;
  else if (enrollmentsKept > 0) pattern = copyPt.terminationFormatStatusEnrollmentsKept;
  return formatMessage(pattern, current);
}

export type TerminationValidation =
  | { input: TerminationInput; errors?: never }
  | { input?: never; errors: TerminationErrors };

type Validated = { draft: TerminationDraft; amounts: TerminationAmounts };

export function validateTermination(
  preview: TerminationPreview,
  { draft, amounts }: Validated,
): TerminationValidation {
  const dueDate = settlementDueDate(preview, { draft, amounts });
  const parsed = contractTerminationConfirmSchema.safeParse({
    contractId: preview.contractId,
    commandId: draft.commandId,
    version: preview.version,
    kind: draft.kind,
    effectiveDate: amounts.effectiveDate,
    waivedInstallmentIds: amounts.overdue.filter((line) => !line.charged).map((line) => line.id),
    feePct: amounts.feePct,
    retainedChargesCents: amounts.chargesCents,
    dueDate: dueDate ?? preview.today,
    enrollmentIds: draft.enrollmentIds,
    reason: draft.reason,
    acknowledged: true,
  });
  const errors: TerminationErrors = {
    ...schemaErrors(parsed.error?.issues ?? []),
    ...amountErrors(preview, amounts),
    ...(dueDate === null && { dueDate: copyPt.terminationSettlementDueInvalid }),
    ...enrollmentError(preview, draft),
  };
  return parsed.success && Object.keys(errors).length === 0 ? { input: parsed.data } : { errors };
}

/** Null when it has to be corrected; without a settlement nothing falls due. */
function settlementDueDate(
  preview: TerminationPreview,
  { draft, amounts }: Validated,
): string | null {
  if (amounts.settlement.totalCents === 0) return preview.today;
  const typed = parseDateBR(draft.dueDate);
  return typed !== null && typed >= preview.today ? typed : null;
}

/** Anything the form has no field for is said beside the reason, the last one before the button. */
function schemaErrors(issues: { path: PropertyKey[]; message: string }[]): TerminationErrors {
  return Object.fromEntries(
    issues.map(({ path, message }) => [path[0] === "feePct" ? "fee" : "reason", message]),
  );
}

function amountErrors(preview: TerminationPreview, amounts: TerminationAmounts): TerminationErrors {
  const earliest = formatDateOnlyBR(preview.earliestEffectiveDate);
  return {
    ...(!amounts.validDate && {
      effectiveDate: formatMessage(copyPt.terminationFormatDateInvalid, earliest),
    }),
    ...(!amounts.validFee && { fee: copyPt.pleaseInformTheFineAndTheNegotiatedCharges }),
    ...(amounts.chargesCents > amounts.settlement.keptChargesCents && {
      charges: copyPt.theNegotiatedChargesShallNotExceedTheCostsIncurred,
    }),
  };
}

function enrollmentError(
  preview: TerminationPreview,
  draft: TerminationDraft,
): Pick<TerminationErrors, "enrollment"> {
  const selected = preview.enrollments.filter((row) => draft.enrollmentIds.includes(row.id));
  if (preview.enrollments.length > 0 && selected.length === 0)
    return { enrollment: copyPt.selectTheEnrollmentThatWillBeTerminated };
  if (selected.some((row) => row.scheduledChanges))
    return { enrollment: copyPt.solveTheScheduleOfThisEnrollmentBeforeContinuing };
  return {};
}
