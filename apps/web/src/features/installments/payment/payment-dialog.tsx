"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Check } from "lucide-react";
import { useRef, type ReactElement } from "react";
import {
  Button,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPortal,
  DialogTitle,
  cn,
  Field,
  FieldError,
  Input,
  Label,
} from "@lazuli/ui";
import type { FinanceInstallmentRow } from "@lazuli/validators";
import { formatBRLFromCents as money } from "~/lib/format";
import { maskDateBR, parseDateBR } from "~/lib/masks";
import { useScrollToError } from "~/lib/scroll-to-error";
import { usePaymentForm, type PaymentFormState } from "./logic";
import { paymentDraftError } from "./draft";
import { FeeSplit } from "./card-fee-fields";
import { CardTerms } from "./card-terms";
import { ChargeList, SingleCharge } from "./payment-charges";
import { useLeavingCharges } from "./leaving-charges";
import {
  chargedInterestCents,
  isLocked,
  paymentReceipts,
  whoPaid,
  type PaymentReceipt,
} from "./payment-lines";
import { PaymentMethodField } from "./payment-method-field";
import { Reveal, Value } from "./payment-parts";
import { PaymentPicker } from "./payment-picker";
import { ReceiptExtras } from "./payment-receipt-extras";
import styles from "./payment.module.css";
const FORM_ID = "register-payments";

type Props = {
  open: boolean;
  rows: FinanceInstallmentRow[];
  onOpenChange: (open: boolean) => void;
  onRegistered: () => void;
};
export function PaymentDialog(props: Props): ReactElement {
  const state = usePaymentForm({ rows: props.rows, onRegistered: props.onRegistered });
  const popup = useRef<HTMLDivElement>(null);
  const close = (open: boolean): void => {
    if (state.isSubmitting()) return;
    if (!open && state.registered) state.finish();
    else props.onOpenChange(open);
  };
  return (
    <Dialog open={props.open} onOpenChange={close}>
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent
          className="gap-0 md:max-w-[47rem]"
          data-student-dialog-motion
          ref={popup}
          initialFocus={() =>
            popup.current?.querySelector<HTMLInputElement>(
              state.draft.items.length > 0 ? 'input[name^="received-"]' : 'input[name="search"]',
            ) ??
            popup.current?.querySelector<HTMLInputElement>('input[name="date"]') ??
            true
          }
        >
          <DialogHeader>
            <DialogTitle>{copyPt.registerPayment}</DialogTitle>
            <DialogDescription>{whoPaid(paymentReceipts(state))}</DialogDescription>
          </DialogHeader>
          <PaymentForm state={state} onClose={() => close(false)} />
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
/** The list grows; "when and how" stays put right above the confirmation. */
export function PaymentForm({
  state,
  onClose,
}: {
  state: PaymentFormState;
  onClose: () => void;
}): ReactElement {
  const fields = useScrollToError(state.revision);
  const receipts = paymentReceipts(state);
  const lines = receipts.flatMap((receipt) => receipt.lines);
  const leaving = useLeavingCharges(receipts, state.dispatch);
  const shown = leaving.shown.flatMap((receipt) => receipt.lines);
  const [only] = lines;
  return (
    <form
      id={FORM_ID}
      noValidate
      className={styles.form}
      data-loading={state.loading || undefined}
      onSubmit={(event) => {
        event.preventDefault();
        state.submit();
      }}
    >
      <fieldset disabled={isLocked(state)} className="contents">
        <legend className="sr-only">{copyPt.dataFromReceipt}</legend>
        <div ref={fields} className="contents">
          <DialogBody className="flex flex-col gap-1 pt-4 pb-2">
            {shown.length === 1 && only ? (
              <SingleCharge key={only.row.installmentId} line={only} state={state} />
            ) : (
              <ChargeList receipts={leaving.shown} state={state} onRemove={leaving.remove} />
            )}
            <PaymentPicker
              key={String(lines.length === 0)}
              state={state}
              onRemoveOnly={
                shown.length === 1 && only
                  ? () => leaving.remove(only.row.installmentId)
                  : undefined
              }
            />
          </DialogBody>
          <WhenAndHow state={state} receipts={receipts} />
        </div>
      </fieldset>
      <PaymentFormNotice state={state} />
      <PaymentFooter state={state} receipts={receipts} onClose={onClose} />
    </form>
  );
}

type SectionProps = { state: PaymentFormState; receipts: PaymentReceipt[] };

/** With several receipts each heading carries its own card, proof and third party. */
function WhenAndHow({ state, receipts }: SectionProps): ReactElement {
  const [first] = receipts;
  const receipt = receipts.length === 1 ? first : undefined;
  return (
    <div className={styles.band}>
      <div className={styles.bandFields}>
        <DateField state={state} />
        <PaymentMethodField state={state} />
      </div>
      {receipt && (
        <>
          <Reveal open={state.draft.externalFinancing}>
            <CardTerms receipt={receipt} state={state} />
          </Reveal>
          <ReceiptExtras key={receipt.commandId} receipt={receipt} state={state} />
        </>
      )}
    </div>
  );
}

function DateField({ state }: { state: PaymentFormState }): ReactElement {
  const invalid = state.revision > 0 && !parseDateBR(state.draft.date);
  return (
    <div className={styles.dateField}>
      <Field>
        <Label>{copyPt.receivedIn}</Label>
        <Input
          name="date"
          autoComplete="off"
          placeholder={copyPt.ddMmYyyyLabel}
          inputMode="numeric"
          size="sm"
          className="font-numeric"
          value={state.draft.date}
          invalid={invalid}
          onChange={(event) =>
            state.dispatch({ type: "date", value: maskDateBR(event.target.value) })
          }
        />
        {invalid && <FieldError match>{copyPt.enterAValidDate}</FieldError>}
      </Field>
    </div>
  );
}

/** Refused before reaching the server: typing fixes it and a new preview would not. */
function isTypedError({ draft, preview, error }: PaymentFormState): boolean {
  const quoted = draft.items.every((item) =>
    preview.some((row) => row.line && row.installmentId === item.row.installmentId),
  );
  return quoted && error !== null && error === paymentDraftError(draft, preview);
}

function PaymentFormNotice({ state }: { state: PaymentFormState }): ReactElement | null {
  if (state.uncertain)
    return (
      <div className={cn(styles.notice, styles.enter)}>
        <p role="alert">{copyPt.theResultHasNotYetBeenWithoutDoublingPayment}</p>
      </div>
    );
  const typed = isTypedError(state);
  // The date field already says it, right above.
  if (!state.error || (typed && !parseDateBR(state.draft.date))) return null;
  return (
    <div className={cn(styles.notice, styles.enter)} data-error>
      <p role="alert">{state.error}</p>
      {!typed && !state.registered && (
        <Button type="button" size="inline" variant="link" onClick={state.refresh}>
          {copyPt.updatePreviewAndCheck}
        </Button>
      )}
    </div>
  );
}

function PaymentFooter({
  state,
  receipts,
  onClose,
}: SectionProps & { onClose: () => void }): ReactElement {
  const disabled =
    state.submitting ||
    (!state.uncertain && !state.registered && (state.loading || state.draft.items.length === 0));
  return (
    <DialogFooter className="mt-0 items-center border-t border-border pt-3.5 max-md:flex-col max-md:items-stretch max-md:gap-2.5">
      <TotalsLine receipts={receipts} />
      <div className={styles.footerButtons}>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={state.submitting}
          onClick={state.registered ? state.finish : onClose}
        >
          {state.registered ? copyPt.finishWithoutResend : copyPt.cancel}
        </Button>
        <Button type="submit" size="sm" disabled={disabled}>
          <Value>{submissionLabel(state, receipts)}</Value>
          <Check aria-hidden />
        </Button>
      </div>
    </DialogFooter>
  );
}

const hasFee = (receipts: PaymentReceipt[]): boolean =>
  receipts.some((receipt) => receipt.fee !== null && receipt.fee.feeCents > 0);

/** Only totals nobody can read elsewhere: nothing for one plain charge. */
function TotalsLine({ receipts }: { receipts: PaymentReceipt[] }): ReactElement {
  const lines = receipts.flatMap((receipt) => receipt.lines);
  if (hasFee(receipts))
    return (
      <div className={styles.totals}>
        <FeeSplit receipts={receipts} />
      </div>
    );
  if (lines.length < 2) return <div className={styles.totals} />;
  const interest = lines.reduce(
    (sum, { quote, ...line }) =>
      // Forgiven interest is not received.
      sum + (quote && line.forgivenCents === 0 ? chargedInterestCents({ ...line, quote }) : 0),
    0,
  );
  const remaining = lines.reduce((sum, line) => sum + (line.quote?.remainingCents ?? 0), 0);
  return (
    <p className={cn(styles.totals, styles.meta, styles.quote)} aria-live="polite">
      {formatMessage(copyPt.formatPayCharges, lines.length)}
      {interest > 0 && (
        <>
          {" · "}
          <Value>{formatMessage(copyPt.formatPayTotalInterest, money(interest))}</Value>
        </>
      )}
      {remaining > 0 && (
        <>
          {" · "}
          <Value>{formatMessage(copyPt.formatPayTotalMissing, money(remaining))}</Value>
        </>
      )}
    </p>
  );
}

function submissionLabel(state: PaymentFormState, receipts: PaymentReceipt[]): string {
  if (state.uploading) return copyPt.sendingProof;
  if (state.registered && !state.submitting) return copyPt.resendProof;
  if (state.submitting) return copyPt.registeringEllipsis;
  if (state.uncertain) return copyPt.checkLog;
  // With a fee one amount would be ambiguous: the two sides are beside the button.
  if (state.draft.items.length === 0 || hasFee(receipts)) return copyPt.registerPayment;
  const total = receipts.reduce((sum, receipt) => sum + receipt.amountCents, 0);
  return formatMessage(copyPt.formatRecord, money(total));
}
