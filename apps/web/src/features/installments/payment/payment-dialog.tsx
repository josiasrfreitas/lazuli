"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Check } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type RefObject,
} from "react";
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
import {
  DiscardRegistrationDialog,
  type DiscardCopy,
} from "~/features/shared/discard-registration-dialog";
import { SessionExpired } from "~/features/shared/session-expired";
import { useSessionHold } from "~/lib/session-hold";
import { trpc } from "~/lib/trpc";
import { formatBRLFromCents as money } from "~/lib/format";
import { maskDateBR, parseDateBR } from "~/lib/masks";
import { useScrollToError } from "~/lib/scroll-to-error";
import { usePaymentForm, type PaymentFormState } from "./logic";
import { hasUnreadableInterest, paymentDraftError } from "./draft";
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
import { registeredMessage, type KeptTerms, type RegisteredPayment } from "./registered-payment";
import styles from "./payment.module.css";
const FORM_ID = "register-payments";

type Props = {
  open: boolean;
  rows: FinanceInstallmentRow[];
  onOpenChange: (open: boolean) => void;
  /** `continues` when the dialog stays open for the next receipt of the pile. */
  onRegistered: (payment: RegisteredPayment, continues: boolean) => void;
  /** Goes on to another payment after each one, with the date and the method kept. */
  repeat?: boolean;
  /** Takes the focus when the control that opened the dialog is no longer there. */
  focusAfter?: () => HTMLElement | null;
};
type Round = { number: number; last: RegisteredPayment | null; kept?: KeptTerms };

export function PaymentDialog(props: Props): ReactElement {
  const [round, setRound] = useState<Round>({ number: 0, last: null });
  const opener = useRef<HTMLElement | null>(null);
  const popup = useRef<HTMLDivElement>(null);
  const registered = useRef(false);
  /** The payment on screen decides whether it may close or has something to ask first. */
  const requestClose = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    if (!props.open) return;
    const active = document.activeElement;
    opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
  }, [props.open]);
  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open) requestClose.current();
      }}
    >
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent
          className="gap-0 md:max-w-[47rem]"
          data-student-dialog-motion
          ref={popup}
          initialFocus={() => firstField(popup.current) ?? true}
          finalFocus={() => {
            const own = opener.current;
            // Once paid, the row it came from is about to lose its button.
            const usable =
              !registered.current && own?.isConnected && !own.matches(":disabled, [inert] *");
            return (usable ? own : props.focusAfter?.()) ?? true;
          }}
        >
          <p role="status" className="sr-only">
            {round.last && registeredMessage(round.last)}
          </p>
          <PaymentRound
            key={round.number}
            round={round}
            rows={round.number === 0 ? props.rows : []}
            requestClose={requestClose}
            onClose={() => props.onOpenChange(false)}
            onRegistered={(payment, { kept, leaving }) => {
              registered.current = true;
              const continues = props.repeat === true && !leaving;
              if (continues) setRound({ number: round.number + 1, last: payment, kept });
              props.onRegistered(payment, continues);
            }}
          />
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

function firstField(root: HTMLElement | null): HTMLInputElement | null {
  const names = ['input[name^="received-"]', 'input[name="search"]', 'input[name="date"]'];
  for (const name of names) {
    const field = root?.querySelector<HTMLInputElement>(name);
    if (field) return field;
  }
  return null;
}

/** One payment from the first charge to its registration; the next one starts from scratch. */
function PaymentRound({
  round,
  rows,
  requestClose,
  onClose,
  onRegistered,
}: {
  round: Round;
  rows: FinanceInstallmentRow[];
  requestClose: RefObject<() => void>;
  onClose: () => void;
  onRegistered: (payment: RegisteredPayment, next: { kept: KeptTerms; leaving: boolean }) => void;
}): ReactElement {
  const leaving = useRef(false);
  const state = usePaymentForm({
    rows,
    kept: round.kept,
    onRegistered: (payment, kept) => onRegistered(payment, { kept, leaving: leaving.current }),
  });
  const [asking, setAsking] = useState(false);
  const utils = trpc.useUtils();
  useSessionHold(state.touched || state.uncertain || state.registered);
  useEffect(() => {
    if (round.number > 0)
      firstField(document.querySelector<HTMLElement>(`#${FORM_ID}`))?.focus({
        preventScroll: true,
      });
  }, [round.number]);
  useLayoutEffect(() => {
    requestClose.current = () => {
      if (state.isSubmitting()) return;
      if (state.registered) {
        leaving.current = true;
        state.finish();
      } else if (state.uncertain || state.touched) setAsking(true);
      else onClose();
    };
  });
  const discard = (): void => {
    // Whether it went through is only known from the lists, which have to be read again.
    if (state.uncertain) void utils.finance.invalidate();
    onClose();
  };
  return (
    <>
      <DialogHeader>
        <DialogTitle>{copyPt.receive}</DialogTitle>
        <DialogDescription>{whoPaid(paymentReceipts(state))}</DialogDescription>
      </DialogHeader>
      <PaymentForm
        state={state}
        last={round.last}
        onClose={state.uncertain ? () => setAsking(true) : onClose}
      />
      {asking && (
        <DiscardRegistrationDialog
          significant
          copy={state.uncertain ? UNCERTAIN_COPY : DISCARD_COPY}
          onKeep={() => setAsking(false)}
          onDiscard={discard}
        />
      )}
    </>
  );
}

const DISCARD_COPY: DiscardCopy = {
  title: copyPt.payDiscardTitle,
  description: copyPt.payDiscardDescription,
  consequence: copyPt.payDiscardConsequence,
  discard: copyPt.discardAndClose,
  keep: copyPt.keepFilling,
};
const UNCERTAIN_COPY: DiscardCopy = {
  title: copyPt.payUncertainCloseTitle,
  description: copyPt.payUncertainCloseDescription,
  consequence: copyPt.payUncertainCloseConsequence,
  discard: copyPt.payCloseAnyway,
  keep: copyPt.payGoBack,
};

/** What was just registered and what the next payment keeps from it. */
function LastPayment({
  payment,
  state,
}: {
  payment: RegisteredPayment;
  state: PaymentFormState;
}): ReactElement {
  const { draft, methods } = state;
  const method = methods.find((entry) => entry.code === draft.method)?.name;
  return (
    <div className={cn(styles.lastPayment, styles.enter)}>
      <Check aria-hidden />
      <p>
        <strong>{registeredMessage(payment)}</strong>{" "}
        {method
          ? formatMessage(copyPt.formatPayKeptTerms, draft.date, method)
          : formatMessage(copyPt.formatPayKeptDate, draft.date)}
      </p>
    </div>
  );
}

/** The list grows; "when and how" stays put right above the confirmation. */
export function PaymentForm({
  state,
  last = null,
  onClose,
}: {
  state: PaymentFormState;
  last?: RegisteredPayment | null;
  onClose: () => void;
}): ReactElement {
  const fields = useScrollToError(state.revision);
  const receipts = paymentReceipts(state);
  const lines = receipts.flatMap((receipt) => receipt.lines);
  const leaving = useLeavingCharges(receipts, state.dispatch);
  const shown = leaving.shown.flatMap((receipt) => receipt.lines);
  const [only] = lines;
  const form = useRef<HTMLFormElement>(null);
  const { submitting } = state;
  useEffect(() => {
    // The fields lock while it is sent: the focus waits on the button that says so.
    if (submitting)
      form.current
        ?.querySelector<HTMLButtonElement>('button[type="submit"]')
        ?.focus({ preventScroll: true });
  }, [submitting]);
  const recheck = (): void => {
    // The pressed button goes away with the notice.
    firstField(form.current)?.focus({ preventScroll: true });
    state.refresh();
  };
  return (
    <form
      ref={form}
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
            {last && <LastPayment payment={last} state={state} />}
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
      <PaymentFormNotice state={state} onRecheck={recheck} />
      <PaymentFooter
        state={state}
        receipts={receipts}
        cancelLabel={last && !state.touched ? copyPt.finish : copyPt.cancel}
        onClose={onClose}
      />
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
  const quoted = draft.items.every(
    (item) =>
      hasUnreadableInterest(item) ||
      preview.some((row) => row.line && row.installmentId === item.row.installmentId),
  );
  return quoted && error !== null && error === paymentDraftError(draft, preview);
}

function PaymentFormNotice({
  state,
  onRecheck,
}: {
  state: PaymentFormState;
  onRecheck: () => void;
}): ReactElement | null {
  if (state.signedOut)
    return (
      <div className={cn(styles.notice, styles.enter)} data-error>
        <SessionExpired uncertain={state.uncertain} onSignedIn={onRecheck} />
      </div>
    );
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
        <Button type="button" size="inline" variant="link" onClick={onRecheck}>
          {copyPt.updatePreviewAndCheck}
        </Button>
      )}
    </div>
  );
}

function PaymentFooter({
  state,
  receipts,
  cancelLabel,
  onClose,
}: SectionProps & { cancelLabel: string; onClose: () => void }): ReactElement {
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
          {state.registered ? copyPt.finishWithoutResend : cancelLabel}
        </Button>
        <Button
          type="submit"
          size="sm"
          disabled={disabled}
          focusableWhenDisabled={state.submitting}
        >
          <Value>{submissionLabel(state, receipts)}</Value>
          <Check aria-hidden />
        </Button>
      </div>
    </DialogFooter>
  );
}

const hasFee = (receipts: PaymentReceipt[]): boolean =>
  receipts.some((receipt) => receipt.fee !== null && receipt.fee.feeCents > 0);

function totalCharges({ interest, lateFee }: { interest: number; lateFee: number }): string {
  if (lateFee <= 0) return copyPt.formatPayTotalInterest;
  return interest > 0 ? copyPt.formatPayTotalFees : copyPt.formatPayTotalLateFee;
}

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
  const lateFee = lines.reduce((sum, line) => sum + (line.manual?.lateFeeCents ?? 0), 0);
  const remaining = lines.reduce((sum, line) => sum + (line.quote?.remainingCents ?? 0), 0);
  return (
    <p className={cn(styles.totals, styles.meta, styles.quote)} aria-live="polite">
      {formatMessage(copyPt.formatPayCharges, lines.length)}
      {interest + lateFee > 0 && (
        <>
          {" · "}
          <Value>
            {formatMessage(totalCharges({ interest, lateFee }), money(interest + lateFee))}
          </Value>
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
  // Nor is there an amount while one charge has none.
  if (state.draft.items.some(hasUnreadableInterest)) return copyPt.registerPayment;
  const total = receipts.reduce((sum, receipt) => sum + receipt.amountCents, 0);
  return formatMessage(copyPt.formatRecord, money(total));
}
