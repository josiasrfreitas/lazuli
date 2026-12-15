"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useEffect, useRef, type ReactElement } from "react";
import { Check } from "lucide-react";
import {
  Button,
  cn,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPortal,
  DialogTitle,
} from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";
import { Value } from "~/features/installments/payment/payment-parts";
import shared from "~/features/installments/payment/payment.module.css";
import { FinancialDialogLoading } from "./financial-dialog-loading";
import { ChargesChoice, NewDueDate, Reason } from "./treatment-conditions";
import { TreatmentParcels } from "./treatment-parcels";
import { MIN_REASON_LENGTH } from "./treatment-request";
import { useTreatment, type TreatmentState } from "./use-treatment";
import styles from "./treatment.module.css";

export const TREATMENT_FORM_ID = "financial-treatment";
const FIRST_FIELD = 'input[name="charges-mode"]:checked, #treatment-until, [data-slot="checkbox"]';
export type TreatmentDialogProps = {
  studentId?: string;
  initialIds?: string[];
  onClose: () => void;
  onConfirmed?: () => void;
};
export function TreatmentDialog({
  studentId,
  initialIds = [],
  onClose,
  onConfirmed,
}: TreatmentDialogProps): ReactElement {
  const state = useTreatment({ studentId, initialIds, onClose, onConfirmed });
  const content = useRef<HTMLDivElement>(null);
  const initialized = useRef(false);
  const firstField = (): HTMLElement | null => firstTreatmentField(content.current);
  const close = (): void => {
    if (!state.isLocked()) onClose();
  };
  useEffect(() => {
    if (state.available.isPending || initialized.current) return;
    initialized.current = true;
    firstField()?.focus({ preventScroll: true });
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent
          ref={content}
          className="gap-0 md:max-w-[60rem]"
          initialFocus={firstField}
          data-student-dialog-motion
        >
          <DialogHeader>
            <DialogTitle>{copyPt.negotiateInstallments}</DialogTitle>
            <DialogDescription>{whoNegotiates(state)}</DialogDescription>
          </DialogHeader>
          <TreatmentForm state={state} onClose={close} />
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

/** The date field stays in the page while closed, so what is hidden must be skipped. */
function firstTreatmentField(content: HTMLElement | null): HTMLElement | null {
  const fields = [...(content?.querySelectorAll<HTMLElement>(FIRST_FIELD) ?? [])].filter(
    (field) => !field.closest("[inert]"),
  );
  return (
    fields.find((field) => field.matches('input[name="charges-mode"]')) ??
    fields.find((field) => field.id === "treatment-until") ??
    fields[0] ??
    content
  );
}

function whoNegotiates({ chosen, available }: TreatmentState): string {
  if (available.isPending) return copyPt.loadingProgress;
  const people = new Map(chosen.map((row) => [row.party.key, row.party.name]));
  if (people.size === 0) return copyPt.treatmentChooseParcels;
  return people.size === 1
    ? ([...people.values()][0] ?? "")
    : formatMessage(copyPt.formatTreatmentStudents, people.size);
}

export function TreatmentForm({
  state,
  onClose,
}: {
  state: TreatmentState;
  onClose: () => void;
}): ReactElement {
  return (
    <form
      id={TREATMENT_FORM_ID}
      noValidate
      className={shared.form}
      onSubmit={(event) => {
        event.preventDefault();
        void state.submit();
      }}
    >
      <fieldset disabled={state.pending || state.uncertain} className="contents">
        <legend className="sr-only">{copyPt.conditionsOfFinancialTreatment}</legend>
        <DialogBody ref={state.body} className="flex flex-col gap-1 pt-4 pb-2">
          {state.available.isPending ? (
            <FinancialDialogLoading />
          ) : (
            <div className={styles.columns}>
              <div className={styles.left}>
                <TreatmentParcels state={state} />
                {state.charges > 0 && <ChargesChoice state={state} />}
              </div>
              <div className={styles.right}>
                <NewDueDate state={state} />
                <Reason state={state} />
              </div>
            </div>
          )}
        </DialogBody>
      </fieldset>
      {state.error && (
        <div
          className={cn(shared.notice, shared.enter)}
          data-error={state.uncertain ? undefined : true}
        >
          <p role="alert">{state.error}</p>
        </div>
      )}
      <TreatmentFooter state={state} onClose={onClose} />
    </form>
  );
}

function TreatmentFooter({
  state,
  onClose,
}: {
  state: TreatmentState;
  onClose: () => void;
}): ReactElement {
  const { available, chosen, pending, uncertain } = state;
  const ready = !available.isPending && !available.isError && chosen.length > 0 && state.acts;
  return (
    <DialogFooter className="mt-0 items-center border-t border-border pt-3.5 max-md:flex-col max-md:items-stretch max-md:gap-2.5">
      {available.isPending ? <div className={shared.totals} /> : <Outcome state={state} />}
      <div className={shared.footerButtons}>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={pending || uncertain}
          onClick={onClose}
        >
          {copyPt.cancel}
        </Button>
        <Button type="submit" size="sm" disabled={pending || (!uncertain && !ready)}>
          {submitLabel(state)} <Check aria-hidden />
        </Button>
      </div>
    </DialogFooter>
  );
}

function submitLabel({ pending, uncertain }: TreatmentState): string {
  if (pending) return copyPt.pleaseWait;
  return uncertain ? copyPt.checkConfirmation : copyPt.confirmAgreement;
}

/** Replaces the separate review step: the same sentence, updated while the agreement is written. */
function Outcome({ state }: { state: TreatmentState }): ReactElement {
  const count = state.chosen.length;
  return (
    <p className={cn(shared.totals, styles.outcome)} aria-live="polite">
      {count > 0 && (
        <>
          <span className={shared.meta}>
            {count === 1
              ? copyPt.treatmentOneBecomes
              : formatMessage(copyPt.formatTreatmentManyBecome, count)}
          </span>{" "}
          <Value className={styles.outcomeValue}>{money(state.balance - state.reduction)}</Value>
        </>
      )}
      {state.validUntil && (
        <span className={cn(shared.meta, shared.enter)}>
          {formatMessage(copyPt.formatTreatmentToPayUntil, state.validUntil)}
        </span>
      )}
      <StillMissing state={state} />
    </p>
  );
}

/** Why the agreement cannot be confirmed yet; on a phone the reason field is below the fold. */
function StillMissing({ state }: { state: TreatmentState }): ReactElement | null {
  if (state.uncertain || state.rows.length === 0) return null;
  if (state.chosen.length === 0)
    return <span className={styles.missing}>{copyPt.treatmentChooseOne}</span>;
  if (!state.acts)
    return (
      <span key="acts" className={styles.missing}>
        {copyPt.treatmentNeedsChange}
      </span>
    );
  if (state.reason.trim().length >= MIN_REASON_LENGTH) return null;
  return (
    <span key="reason" className={styles.missing}>
      <Button
        type="button"
        size="inline"
        variant="link"
        disabled={state.pending}
        onClick={() => document.querySelector<HTMLElement>("#treatment-reason")?.focus()}
      >
        {copyPt.treatmentReasonMissing}
      </Button>
    </span>
  );
}
