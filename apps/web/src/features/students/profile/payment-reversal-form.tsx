"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import { CircleX, Paperclip, RotateCcw } from "lucide-react";
import type { RouterOutputs } from "@lazuli/api";
import { saoPauloDateOnly } from "@lazuli/domain";
import {
  financeReversePaymentInputSchema,
  MAX_PAYMENT_PROOF_BYTES,
  PAYMENT_PROOF_ACCEPT,
  type z,
} from "@lazuli/validators";
import {
  Button,
  Field,
  FieldError,
  FormRow,
  FormSection,
  FileUpload,
  Input,
  Label,
  SegmentedControl,
  SegmentedControlItem,
  Textarea,
  ToastAlert,
} from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { formatBRLFromCents, formatDateOnlyBR } from "~/lib/format";
import { uploadPaymentReversalProof } from "~/features/installments/payment/payment-reversal-proof";

import { maskDateBR, parseDateBR } from "~/lib/masks";
import { isSignedOut, SessionExpired } from "~/features/shared/session-expired";
import { AlsoReopens, isOwnAllocation, ReversalAllocations } from "./payment-reversal-allocations";
import { ReversedFee } from "./payment-reversal-fee";
import { ReversalHistory } from "./payment-reversal-history";

type Options = RouterOutputs["finance"]["paymentReversalOptions"];
type Method = RouterOutputs["finance"]["paymentMethods"][number];
type Kind = "CANCELLATION" | "REFUND";
export type Attempt = z.infer<typeof financeReversePaymentInputSchema>;

/** What another screen told staff to cancel, so nobody has to look for it or work it out. */
export type AskedCancellation = {
  paymentEntryId: string;
  paymentAllocationId: string;
  amountCents: number;
};

type FormProps = {
  /** Whose record this is: a shared payment starts with this student's part only. */
  studentId: string;
  asked?: AskedCancellation | undefined;
  options: Options;
  methods: Method[];
  methodsLoading: boolean;
  attempt: Attempt | null;
  uncertain: boolean;
  onAttemptChange: (attempt: Attempt | null) => void;
  onUncertainChange: (uncertain: boolean) => void;
  onBusyChange: (busy: boolean) => void;
  /** Whether closing would lose something typed, chosen or attached. */
  onTouchedChange: (touched: boolean) => void;
  onSaved: () => Promise<void>;
  /** Refused because the receipt is no longer as shown: read it again, keeping what was typed. */
  onStale: () => Promise<void>;
};

const DATE_ONLY_LENGTH = 10;
const MAX_REFUND_REFERENCE_LENGTH = 120;
const MAX_REVERSAL_REASON_LENGTH = 500;

type ReversalFields = {
  today: string;
  kind: Kind;
  setKind: (kind: Kind) => void;
  amounts: Record<string, number | null>;
  setAmounts: (
    update: (current: Record<string, number | null>) => Record<string, number | null>,
  ) => void;
  date: string;
  setDate: (date: string) => void;
  method: string;
  setMethod: (method: string) => void;
  reference: string;
  setReference: (reference: string) => void;
  reason: string;
  setReason: (reason: string) => void;
  proof: File | undefined;
  setProof: (proof: File | undefined) => void;
  error: string;
  setError: (error: string) => void;
  signedOut: boolean;
  setSignedOut: (signedOut: boolean) => void;
  committedId: string | null;
  setCommittedId: (id: string | null) => void;
  uploadId: string;
  commandId: string;
  reverse: { isPending: boolean; mutateAsync: (command: Attempt) => Promise<{ id: string }> };
  uploading: boolean;
  setUploading: (uploading: boolean) => void;
  allocations: Attempt["allocations"];
  total: number;
  tooMuch: boolean;
  busy: boolean;
  locked: boolean;
};

function initialAmounts({
  options,
  attempt,
  studentId,
  asked,
}: Pick<FormProps, "options" | "attempt" | "studentId" | "asked">): Record<string, number | null> {
  if (!attempt && asked?.paymentEntryId === options.paymentEntryId)
    return Object.fromEntries(
      options.allocations.map((row) => [
        row.id,
        row.id === asked.paymentAllocationId
          ? Math.min(asked.amountCents, row.availableAmountCents)
          : 0,
      ]),
    );
  return Object.fromEntries(
    options.allocations.map((row) => [
      row.id,
      attempt?.allocations.find((line) => line.paymentAllocationId === row.id)?.amountCents ??
        (attempt || !isOwnAllocation(row, studentId) ? 0 : row.availableAmountCents),
    ]),
  );
}

function reversalDefaults(
  attempt: Attempt | null,
  { today, isAsked }: { today: string; isAsked: boolean },
): {
  kind: Kind;
  date: string;
  method: string;
  reference: string;
  reason: string;
} {
  return {
    kind: attempt?.kind ?? (isAsked ? "CANCELLATION" : "REFUND"),
    date: defaultRefundDate(attempt, today),
    method: attempt?.refundMethod ?? "",
    reference: attempt?.refundReference ?? "",
    reason: attempt?.reason ?? "",
  };
}

function defaultRefundDate(attempt: Attempt | null, today: string): string {
  return formatDateOnlyBR(attempt?.occurredOn?.toISOString().slice(0, DATE_ONLY_LENGTH) ?? today);
}

function selectedAllocations(
  options: Options,
  amounts: Record<string, number | null>,
): Attempt["allocations"] {
  return options.allocations.flatMap((row) => {
    const amountCents = amounts[row.id] ?? 0;
    return amountCents > 0 ? [{ paymentAllocationId: row.id, amountCents }] : [];
  });
}

function reversalTotals(
  options: Options,
  amounts: Record<string, number | null>,
): {
  allocations: Attempt["allocations"];
  total: number;
  tooMuch: boolean;
} {
  const allocations = selectedAllocations(options, amounts);
  return {
    allocations,
    total: allocations.reduce((sum, row) => sum + row.amountCents, 0),
    tooMuch: options.allocations.some((row) => (amounts[row.id] ?? 0) > row.availableAmountCents),
  };
}

/** Tells the dialog whether the form still says what it opened with. */
function useTouched(fields: ReversalFields, onChange: (touched: boolean) => void): void {
  const { kind, amounts, date, method, reference, reason, proof } = fields;
  const typed = JSON.stringify([kind, amounts, date, method, reference, reason, proof?.name]);
  const [untouched] = useState(typed);
  const touched = typed !== untouched;
  useEffect(() => {
    onChange(touched);
    return () => onChange(false);
  }, [onChange, touched]);
}

const useReversalFields = (props: FormProps): ReversalFields => {
  const { options, attempt } = props;
  const today = saoPauloDateOnly(new Date());
  const defaults = reversalDefaults(attempt, {
    today,
    isAsked: props.asked?.paymentEntryId === options.paymentEntryId,
  });
  const [kind, setKind] = useState<Kind>(defaults.kind);
  const [amounts, setAmounts] = useState<Record<string, number | null>>(() =>
    initialAmounts(props),
  );
  const [date, setDate] = useState(defaults.date);
  const [method, setMethod] = useState(defaults.method);
  const [reference, setReference] = useState(defaults.reference);
  const [reason, setReason] = useState(defaults.reason);
  const [proof, setProof] = useState<File | undefined>();
  const [error, setError] = useState("");
  const [signedOut, setSignedOut] = useState(false);
  const [committedId, setCommittedId] = useState<string | null>(null);
  const [ids] = useState(() => ({ uploadId: crypto.randomUUID(), commandId: crypto.randomUUID() }));
  const reverse = trpc.finance.reversePayment.useMutation();
  const [uploading, setUploading] = useState(false);
  const { allocations, total, tooMuch } = reversalTotals(options, amounts);
  const busy = reverse.isPending || uploading;
  const locked = busy || Boolean(attempt) || Boolean(committedId);
  return {
    today,
    kind,
    setKind,
    amounts,
    setAmounts,
    date,
    setDate,
    method,
    setMethod,
    reference,
    setReference,
    reason,
    setReason,
    proof,
    setProof,
    error,
    setError,
    signedOut,
    setSignedOut,
    committedId,
    setCommittedId,
    ...ids,
    reverse,
    uploading,
    setUploading,
    allocations,
    total,
    tooMuch,
    busy,
    locked,
  };
};

function useUploadAction(
  props: FormProps,
  state: ReversalFields,
): (reversalId: string) => Promise<void> {
  return async (reversalId) => {
    if (!state.proof) {
      await props.onSaved();
      return;
    }
    state.setUploading(true);
    props.onBusyChange(true);
    try {
      await uploadPaymentReversalProof({
        id: state.uploadId,
        paymentReversalId: reversalId,
        file: state.proof,
      });
      await props.onSaved();
    } catch (error_) {
      state.setError(
        formatMessage(
          copyPt.formatTransactionRecordedTheReceiptWasNotSent,
          error_ instanceof Error ? error_.message : copyPt.tryAgain4,
        ),
      );
    } finally {
      state.setUploading(false);
      props.onBusyChange(false);
    }
  };
}

function reversalErrorMessage(error_: Error | null, rejected: boolean): string {
  if (!rejected) return copyPt.resultNotConfirmedYetRecoverSameOperationBeforeProceeding;
  return error_ instanceof Error ? error_.message : copyPt.recordOperationFailed;
}

function isReversalRejected(error_: Error | null): boolean {
  const code = (error_ as { data?: { code?: string } } | null)?.data?.code;
  return ["BAD_REQUEST", "CONFLICT", "FORBIDDEN"].includes(code ?? "");
}

function explainFailure({
  props,
  state,
  failure,
}: {
  props: FormProps;
  state: ReversalFields;
  failure: Error | null;
}): void {
  if (isSignedOut(failure)) {
    // Nothing was recorded. The form keeps its command id, so sending again is the same command.
    if (!props.uncertain) props.onAttemptChange(null);
    state.setSignedOut(true);
    return;
  }
  const rejected = isReversalRejected(failure);
  if (rejected) {
    props.onAttemptChange(null);
    void props.onStale();
  }
  props.onUncertainChange(!rejected);
  state.setError(reversalErrorMessage(failure, rejected));
}

function useConfirmAction(input: {
  props: FormProps;
  state: ReversalFields;
  upload: (reversalId: string) => Promise<void>;
}): (command: Attempt) => Promise<void> {
  const { props, state, upload } = input;
  return async (command) => {
    if (state.busy || state.committedId) return;
    state.setError("");
    state.setSignedOut(false);
    props.onAttemptChange(command);
    props.onBusyChange(true);
    try {
      const result = await state.reverse.mutateAsync(command);
      props.onAttemptChange(null);
      props.onUncertainChange(false);
      state.setCommittedId(result.id);
      await (command.kind === "REFUND" && state.proof ? upload(result.id) : props.onSaved());
    } catch (error_) {
      explainFailure({ props, state, failure: error_ instanceof Error ? error_ : null });
    } finally {
      props.onBusyChange(false);
    }
  };
}

function validRefundDate(date: string | null, range: { earliest: string; today: string }): boolean {
  return date !== null && date >= range.earliest && date <= range.today;
}

function useSubmitAction(input: {
  props: FormProps;
  state: ReversalFields;
  confirm: (command: Attempt) => Promise<void>;
}): (event: FormEvent<HTMLFormElement>) => void {
  return (event) => {
    event.preventDefault();
    // Opened from the payment form, the event would reach that form too.
    event.stopPropagation();
    const { props, state, confirm } = input;
    if (props.attempt || state.locked || disabledSubmit(state)) return;
    const date = parseDateBR(state.date);
    if (
      state.kind === "REFUND" &&
      !validRefundDate(date, { earliest: props.options.date, today: state.today })
    ) {
      state.setError(copyPt.enterAValidDateBetweenReceiptAndToday);
      event.currentTarget.querySelector<HTMLInputElement>('[name="refund-date"]')?.focus();
      return;
    }
    void confirm({
      commandId: state.commandId,
      paymentEntryId: props.options.paymentEntryId,
      kind: state.kind,
      seenAvailableCents: props.options.availableAmountCents,
      ...(state.kind === "REFUND"
        ? {
            occurredOn: new Date(`${date}T00:00:00.000Z`),
            refundMethod: state.method,
            refundReference: state.reference || null,
          }
        : {}),
      reason: state.reason || null,
      allocations: state.allocations,
    });
  };
}

export function PaymentReversalForm(props: FormProps): ReactElement {
  const state = useReversalFields(props);
  useTouched(state, props.onTouchedChange);
  const upload = useUploadAction(props, state);
  const confirm = useConfirmAction({ props, state, upload });
  const submit = useSubmitAction({ props, state, confirm });
  const form = useRef<HTMLFormElement>(null);
  return (
    <div className="grid content-start gap-4">
      <form ref={form} className="grid gap-4" noValidate onSubmit={submit}>
        <ReversalKind state={state} />
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <div className="grid gap-4">
            <ReversalAllocations
              options={props.options}
              studentId={props.studentId}
              amounts={state.amounts}
              locked={state.locked}
              onAmount={(id, cents) => state.setAmounts((current) => ({ ...current, [id]: cents }))}
            />
            <ReversalReason state={state} />
          </div>
          <div
            className={`min-w-0 border-t border-border pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-5 ${state.kind === "CANCELLATION" ? "invisible" : ""}`}
            inert={state.kind === "CANCELLATION"}
            aria-hidden={state.kind === "CANCELLATION"}
          >
            <RefundFields props={props} state={state} />
          </div>
        </div>
        {state.signedOut && (
          <div className="grid justify-items-start gap-1 rounded-md bg-muted px-3 py-2 text-caption text-destructive">
            <SessionExpired
              uncertain={props.uncertain}
              onSignedIn={() => {
                // The pressed button goes away with the notice.
                form.current
                  ?.querySelector<HTMLElement>(
                    '[name="reversal-reason"]:not(:disabled), [data-recover]',
                  )
                  ?.focus();
                state.setSignedOut(false);
                void props.onStale();
              }}
            />
          </div>
        )}
        {state.error && <ToastAlert variant="destructive">{state.error}</ToastAlert>}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <div className="grid gap-0.5" aria-live="polite" aria-atomic="true">
            <span className="text-caption text-muted-foreground">{copyPt.totalToBeReopened}</span>
            <span className="font-numeric text-lg font-semibold tabular-nums">
              {formatBRLFromCents(state.total)}
            </span>
            <AlsoReopens
              options={props.options}
              studentId={props.studentId}
              amounts={state.amounts}
            />
            <ReversedFee
              options={props.options}
              kind={state.kind}
              allocations={state.allocations}
            />
          </div>
          <ReversalSubmit props={props} state={state} upload={upload} confirm={confirm} />
        </div>
      </form>
      <ReversalHistory props={props} />
    </div>
  );
}

function ReversalKind({ state }: { state: ReversalFields }): ReactElement {
  return (
    <div className="grid gap-2">
      <SegmentedControl
        size="sm"
        wrap
        aria-label={copyPt.operationType}
        value={state.kind}
        disabled={state.locked}
        onValueChange={(value) => {
          if (value === "CANCELLATION" || value === "REFUND") state.setKind(value);
        }}
      >
        <SegmentedControlItem value="REFUND">
          <RotateCcw aria-hidden="true" className="mr-1.5 size-3.5 shrink-0" />
          {copyPt.reversal}
        </SegmentedControlItem>
        <SegmentedControlItem value="CANCELLATION">
          <CircleX aria-hidden="true" className="mr-1.5 size-3.5 shrink-0" />
          {copyPt.cancelReceive}
        </SegmentedControlItem>
      </SegmentedControl>
      <p className="text-caption text-muted-foreground">
        {state.kind === "CANCELLATION"
          ? copyPt.correctsReceiptReleasedMistakeOriginalMonth
          : copyPt.registersReturnAlreadyMadeDateItOccurred}
      </p>
    </div>
  );
}

function RefundFields({ props, state }: { props: FormProps; state: ReversalFields }): ReactElement {
  const date = parseDateBR(state.date);
  const invalidDate =
    Boolean(state.error) &&
    !validRefundDate(date, { earliest: props.options.date, today: state.today });
  return (
    <FormSection title={copyPt.returnData}>
      <FormRow columns={2}>
        <Field>
          <Label htmlFor="refund-date">{copyPt.itemReturnDate}</Label>
          <Input
            id="refund-date"
            size="sm"
            name="refund-date"
            autoComplete="off"
            placeholder={copyPt.ddMmYyyyLabel}
            inputMode="numeric"
            maxLength={DATE_ONLY_LENGTH}
            aria-invalid={invalidDate || undefined}
            aria-describedby={invalidDate ? "refund-date-error" : undefined}
            value={state.date}
            disabled={state.locked}
            onChange={(event) => {
              state.setDate(maskDateBR(event.target.value));
              state.setError("");
            }}
          />
          {invalidDate && (
            <FieldError id="refund-date-error" match>
              {copyPt.enterADateBetweenReceiptAndToday}
            </FieldError>
          )}
        </Field>
        <Field>
          <Label htmlFor="refund-method">{copyPt.formOfReturn}</Label>
          <select
            id="refund-method"
            name="refund-method"
            autoComplete="off"
            required
            value={state.method}
            disabled={state.locked || props.methodsLoading}
            onChange={(event) => state.setMethod(event.target.value)}
            className="h-control-sm w-full min-w-0 rounded-sm border border-input bg-field px-3 text-control text-foreground outline-none focus-visible:border-ring focus-visible:shadow-focus disabled:cursor-not-allowed disabled:opacity-disabled"
          >
            <option value="">{copyPt.select}</option>
            {props.methods.map((item) => (
              <option key={item.code} value={item.code}>
                {item.name}
              </option>
            ))}
          </select>
        </Field>
      </FormRow>
      <Field>
        <Label htmlFor="refund-reference">{copyPt.transactionReferenceOptional}</Label>
        <Input
          id="refund-reference"
          name="refund-reference"
          autoComplete="off"
          placeholder={copyPt.transactionCodeOrIdentification}
          size="sm"
          maxLength={MAX_REFUND_REFERENCE_LENGTH}
          value={state.reference}
          disabled={state.locked}
          onChange={(event) => state.setReference(event.target.value)}
        />
      </Field>
      <RefundProofField state={state} />
    </FormSection>
  );
}

function RefundProofField({ state }: { state: ReversalFields }): ReactElement {
  return (
    <div className="min-w-0">
      <FileUpload
        compact
        value={state.proof ? [state.proof] : []}
        onValueChange={(files) => state.setProof(files[0])}
        onValidationError={state.setError}
        accept={PAYMENT_PROOF_ACCEPT}
        acceptLabel="PDF, JPG ou PNG"
        maxSize={MAX_PAYMENT_PROOF_BYTES}
        disabled={state.locked}
        status={state.uploading ? "uploading" : "idle"}
        renderTrigger={(picker) => (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={picker.disabled}
            onClick={picker.open}
          >
            <Paperclip aria-hidden="true" /> {copyPt.attachProofOptional}
          </Button>
        )}
      />
    </div>
  );
}

function ReversalReason({ state }: { state: ReversalFields }): ReactElement {
  return (
    <Field>
      <Label htmlFor="reversal-reason">{copyPt.reasonOptional}</Label>
      <Textarea
        id="reversal-reason"
        name="reversal-reason"
        autoComplete="off"
        placeholder={copyPt.describeTheReasonIfNecessary}
        size="sm"
        rows={2}
        maxLength={MAX_REVERSAL_REASON_LENGTH}
        value={state.reason}
        disabled={state.locked}
        onChange={(event) => state.setReason(event.target.value)}
      />
    </Field>
  );
}

function ReversalSubmit({
  props,
  state,
  upload,
  confirm,
}: {
  props: FormProps;
  state: ReversalFields;
  upload: (reversalId: string) => Promise<void>;
  confirm: (command: Attempt) => Promise<void>;
}): ReactElement {
  const pendingAttempt = props.attempt;
  if (props.uncertain && pendingAttempt)
    return (
      <Button
        type="button"
        data-recover
        loading={state.busy}
        onClick={() => void confirm(pendingAttempt)}
      >
        {copyPt.recoverTheSameOperation}
      </Button>
    );
  const committedId = state.committedId;
  if (committedId && state.proof && state.error)
    return (
      <Button type="button" loading={state.uploading} onClick={() => void upload(committedId)}>
        {copyPt.trySendingProof}
      </Button>
    );
  return (
    <Button type="submit" disabled={disabledSubmit(state)} loading={state.busy}>
      <RotateCcw aria-hidden="true" />{" "}
      {state.kind === "CANCELLATION" ? copyPt.confirmCancellation : copyPt.registerReversal}
    </Button>
  );
}

function disabledSubmit(state: ReversalFields): boolean {
  return (
    state.total <= 0 || state.tooMuch || state.locked || (state.kind === "REFUND" && !state.method)
  );
}
