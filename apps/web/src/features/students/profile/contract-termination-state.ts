import copyPt from "../../../i18n/pt";
import { useState, type RefObject } from "react";
import type { RouterInputs, RouterOutputs } from "@lazuli/api";
import {
  studentStatusAfterTermination,
  terminationFeePct,
  terminationSettlement,
  type TerminationSettlement,
} from "@lazuli/domain";
import {
  contractTerminationConfirmSchema,
  STUDENT_STATUS_LABELS,
  studentStatusSchema,
  type ContractTerminationKind,
} from "@lazuli/validators";
import { formatDateOnlyBR } from "~/lib/format";
import { parseDateBR } from "~/lib/masks";
import { useScrollToError } from "~/lib/scroll-to-error";
import { formatMessage } from "../../../i18n/format-message";

export type TerminationPreview = RouterOutputs["finance"]["previewTermination"];
export type TerminationInput = RouterInputs["finance"]["confirmTermination"];
export type TerminationErrors = Partial<
  Record<"effectiveDate" | "fee" | "dueDate" | "reason", string>
>;

export type TerminationDraft = {
  commandId: string;
  kind: ContractTerminationKind;
  /** Typed dates, `dd/mm/aaaa`. */
  effectiveDate: string;
  dueDate: string;
  waivedIds: string[];
  /** Undefined follows the contract until staff type a fee; null is an emptied field. */
  feeCents: number | null | undefined;
  /** Undefined follows the installments still charged. */
  charges: number | null | undefined;
  /** Undefined follows the default until staff choose. */
  enrollmentIds: string[] | undefined;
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
    feeCents: undefined,
    charges: undefined,
    enrollmentIds: undefined,
    reason: "",
  };
}

/** A pause is not a breach of the contract, so it starts without the fee. */
function defaultFeeCents(preview: TerminationPreview, kind: ContractTerminationKind): number {
  return kind === "PAUSE" ? 0 : preview.defaultFeeCents;
}

/**
 * The enrollments that end with the contract. While another contract is in force, as when this one
 * was created twice, the student goes on studying unless staff say otherwise.
 */
export function endingEnrollments(
  preview: TerminationPreview,
  { enrollmentIds }: Pick<TerminationDraft, "enrollmentIds">,
): TerminationPreview["enrollments"] {
  if (!enrollmentIds) return preview.student.otherContract ? [] : preview.enrollments;
  return preview.enrollments.filter((row) => enrollmentIds.includes(row.id));
}

export type TerminationState = {
  draft: TerminationDraft;
  change: (next: Partial<TerminationDraft>) => void;
  errors: TerminationErrors;
  /** Shows what has to be corrected and takes the reader to the first of them. */
  refuse: (errors: TerminationErrors) => void;
  bodyRef: RefObject<HTMLDivElement | null>;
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
  const [refusals, setRefusals] = useState(0);
  const bodyRef = useScrollToError(refusals);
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
    refuse: (next) => {
      setErrors(next);
      setRefusals((count) => count + 1);
    },
    bodyRef,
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
  feeCents: number;
  /** The share of everything unpaid that the fee stands for. */
  feePct: number;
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
  const feeCents =
    draft.feeCents === undefined ? defaultFeeCents(preview, draft.kind) : (draft.feeCents ?? 0);
  const terms = { effectiveDate, waivedIds: draft.waivedIds, feeCents };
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
    feeCents,
    feePct: terminationFeePct(preview.openPrincipalCents, feeCents),
    chargesCents,
    overdue: preview.lines
      .filter((line) => settlement.overdueIds.includes(line.id))
      .toSorted((left, right) => left.dueDate.localeCompare(right.dueDate))
      .map((line) => ({ ...line, charged: !draft.waivedIds.includes(line.id) })),
    settlement,
  };
}

/** Attended classes stay inside the enrollment, even when the contract ends before them. */
export function exitDateOf(
  row: TerminationPreview["enrollments"][number],
  effectiveDate: string,
): string {
  return row.earliestExitDate > effectiveDate ? row.earliestExitDate : effectiveDate;
}

/** What the reader needs to know before confirming: whether the student leaves with the contract. */
export function terminationStatusText(
  preview: TerminationPreview,
  draft: Pick<TerminationDraft, "kind" | "enrollmentIds">,
): string {
  const enrollmentsKept = preview.enrollments.length - endingEnrollments(preview, draft).length;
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
    feeCents: draft.feeCents === null ? undefined : amounts.feeCents,
    retainedChargesCents: amounts.chargesCents,
    dueDate: dueDate ?? preview.today,
    enrollmentIds: endingEnrollments(preview, draft).map((row) => row.id),
    reason: draft.reason,
    acknowledged: true,
  });
  const errors: TerminationErrors = {
    ...schemaErrors(parsed.error?.issues ?? []),
    ...amountErrors(preview, amounts),
    ...(dueDate === null && { dueDate: copyPt.terminationSettlementDueInvalid }),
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
    issues.map(({ path, message }) => [path[0] === "feeCents" ? "fee" : "reason", message]),
  );
}

function amountErrors(preview: TerminationPreview, amounts: TerminationAmounts): TerminationErrors {
  if (amounts.validDate) return {};
  const earliest = formatDateOnlyBR(preview.earliestEffectiveDate);
  return { effectiveDate: formatMessage(copyPt.terminationFormatDateInvalid, earliest) };
}
