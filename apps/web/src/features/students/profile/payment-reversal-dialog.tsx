"use client";
import copyPt from "../../../i18n/pt";
import { useEffect, useRef, useState, type ReactElement } from "react";
import { Check } from "lucide-react";
import type { RouterOutputs } from "@lazuli/api";
import { financeReversePaymentInputSchema } from "@lazuli/validators";
import {
  Button,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogPortal,
  DialogTitle,
  ToastAlert,
  toastManager,
} from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import {
  DiscardRegistrationDialog,
  type DiscardCopy,
} from "~/features/shared/discard-registration-dialog";
import { useSessionHold } from "~/lib/session-hold";
import { formatBRLFromCents, formatDateOnlyBR } from "~/lib/format";
import {
  PaymentReversalForm,
  type AskedCancellation,
  type Attempt,
  type AskedReversal,
} from "./payment-reversal-form";
import { PaymentChoicesLoading, PaymentReversalLoading } from "./payment-reversal-loading";

type Payment = RouterOutputs["finance"]["studentPayments"]["rows"][number];
type Options = RouterOutputs["finance"]["paymentReversalOptions"];
type Method = RouterOutputs["finance"]["paymentMethods"][number];

function attemptKey(studentId: string): string {
  return `lazuli:payment-reversal-attempt:${studentId}`;
}

function savedAttempt(studentId: string): Attempt | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(attemptKey(studentId));
    if (!raw) return null;
    const parsed = financeReversePaymentInputSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function persistAttempt(studentId: string, value: Attempt | null): void {
  try {
    if (value) sessionStorage.setItem(attemptKey(studentId), JSON.stringify(value));
    else sessionStorage.removeItem(attemptKey(studentId));
  } catch {
    // The mounted dialog still retains the exact command if storage is unavailable.
  }
}

/** Everything a cancelled receipt changes on the screens around the dialog. */
function useFinanceRefresh(): () => Promise<void> {
  const utils = trpc.useUtils();
  return async () => {
    await Promise.allSettled([
      utils.finance.installments.invalidate(),
      utils.finance.studentSummary.invalidate(),
      utils.finance.studentPayments.invalidate(),
      utils.finance.studentLedger.invalidate(),
      utils.finance.previewPayments.invalidate(),
      utils.finance.treatmentUndoOptions.invalidate(),
      utils.dashboard.invalidate(),
      utils.activity.invalidate(),
    ]);
  };
}

type DialogProps = {
  studentId: string;
  /** The part of a receipt somebody was told to cancel; the dialog closes once that is done. */
  asked?: AskedCancellation | undefined;
  /** The receipt it is opened for; the dialog closes once that is recorded. */
  part?: AskedReversal | undefined;
  onClose: () => void;
};
/** The receipt already chosen, by an attempt without an answer or by who opened the dialog. */
const openedFor = (
  attempt: Attempt | null,
  { asked, part }: Pick<DialogProps, "asked" | "part">,
): string | null =>
  attempt?.paymentEntryId ?? asked?.paymentEntryId ?? part?.paymentEntryId ?? null;

export function PaymentReversalDialog({
  studentId,
  asked,
  part,
  onClose,
}: DialogProps): ReactElement {
  const [attempt, setAttempt] = useState<Attempt | null>(() => savedAttempt(studentId));
  const [uncertain, setUncertain] = useState(Boolean(attempt));
  const [selectedId, setSelectedId] = useState(openedFor(attempt, { asked, part }));
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);
  const [version, setVersion] = useState(0);
  const payments = trpc.finance.studentPayments.useInfiniteQuery(
    { studentId },
    { getNextPageParam: (page) => page.nextCursor },
  );
  const rows = payments.data?.pages.flatMap((page) => page.rows) ?? [];
  const paymentId = selectedId ?? rows[0]?.id ?? null;
  const options = trpc.finance.paymentReversalOptions.useQuery(
    { paymentEntryId: paymentId ?? "" },
    { enabled: Boolean(paymentId) },
  );
  const methods = trpc.finance.paymentMethods.useQuery();
  const refreshFinance = useFinanceRefresh();

  function retainAttempt(value: Attempt | null): void {
    setAttempt(value);
    persistAttempt(studentId, value);
  }

  async function refresh(): Promise<void> {
    await Promise.allSettled([options.refetch(), payments.refetch(), refreshFinance()]);
    setVersion((current) => current + 1);
    if (!asked && !part) return;
    toastManager.add({
      title: part?.kind === "REFUND" ? copyPt.refundPartSaved : copyPt.receiveCancelled,
      type: "success",
    });
    onClose();
  }

  return (
    <PaymentReversalDialogView
      studentId={studentId}
      asked={asked}
      part={part}
      touched={touched}
      onTouchedChange={setTouched}
      rows={rows}
      paymentId={paymentId}
      paymentPending={payments.isPending}
      paymentError={payments.isError}
      hasNextPage={payments.hasNextPage}
      fetchingNextPage={payments.isFetchingNextPage}
      onLoadMore={() => void payments.fetchNextPage()}
      onSelect={setSelectedId}
      options={options.data}
      optionsPending={options.isPending}
      optionsError={options.isError}
      methods={methods.data ?? []}
      methodsLoading={methods.isPending}
      attempt={attempt}
      uncertain={uncertain}
      busy={busy}
      version={version}
      onAttemptChange={retainAttempt}
      onUncertainChange={setUncertain}
      onBusyChange={setBusy}
      onSaved={refresh}
      onStale={async () => {
        await Promise.allSettled([options.refetch(), payments.refetch()]);
      }}
      onClose={onClose}
    />
  );
}

type DialogViewProps = {
  studentId: string;
  asked: AskedCancellation | undefined;
  part: AskedReversal | undefined;
  touched: boolean;
  onTouchedChange: (touched: boolean) => void;
  rows: Payment[];
  paymentId: string | null;
  paymentPending: boolean;
  paymentError: boolean;
  hasNextPage: boolean | undefined;
  fetchingNextPage: boolean;
  onLoadMore: () => void;
  onSelect: (id: string) => void;
  options: Options | undefined;
  optionsPending: boolean;
  optionsError: boolean;
  methods: Method[];
  methodsLoading: boolean;
  attempt: Attempt | null;
  uncertain: boolean;
  busy: boolean;
  version: number;
  onAttemptChange: (attempt: Attempt | null) => void;
  onUncertainChange: (uncertain: boolean) => void;
  onBusyChange: (busy: boolean) => void;
  onSaved: () => Promise<void>;
  onStale: () => Promise<void>;
  onClose: () => void;
};

function PaymentReversalDialogView(props: DialogViewProps): ReactElement {
  const popup = useRef<HTMLDivElement>(null);
  const focused = useRef(false);
  const [asking, setAsking] = useState(false);
  useSessionHold(props.touched || Boolean(props.attempt));
  const focusFirstControl = (): HTMLElement | null => {
    const control = popup.current?.querySelector<HTMLElement>(
      '[data-payment-choice][aria-pressed="true"]:not(:disabled), form button:not(:disabled)',
    );
    if (control) focused.current = true;
    return control ?? null;
  };
  useEffect(() => {
    if (!focused.current) focusFirstControl()?.focus();
  }, [props.paymentPending, props.optionsPending]);
  return (
    <Dialog
      open
      onOpenChange={(open, event) => {
        if (!open && (props.busy || props.attempt)) event.cancel();
        else if (!open && props.touched) setAsking(true);
        else if (!open) props.onClose();
      }}
    >
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent
          className="md:max-w-[min(72rem,calc(100vw-2rem))]"
          motion="subtle"
          ref={popup}
          initialFocus={() => focusFirstControl() ?? popup.current ?? true}
          showCloseButton={!props.busy && !props.attempt}
        >
          <DialogHeader>
            <DialogTitle>{copyPt.cancelOrDelayReceipt}</DialogTitle>
            <DialogDescription>
              {copyPt.chooseReceiptValuesInstallmentsWillReopened}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="mt-5">
            <div className="flex flex-col gap-5 md:flex-row">
              <PaymentList {...props} />
              <ReversalPanel {...props} />
            </div>
          </DialogBody>
          {asking && (
            <DiscardRegistrationDialog
              significant
              copy={DISCARD_COPY}
              onKeep={() => setAsking(false)}
              onDiscard={props.onClose}
            />
          )}
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

const DISCARD_COPY: DiscardCopy = {
  title: copyPt.reversalDiscardTitle,
  description: copyPt.payDiscardDescription,
  consequence: copyPt.payDiscardConsequence,
  discard: copyPt.discardAndClose,
  keep: copyPt.keepFilling,
};

function PaymentList(props: DialogViewProps): ReactElement {
  return (
    <section className="relative w-full min-w-0 shrink-0 md:w-56" aria-label={copyPt.receipts2}>
      <div className="grid min-h-0 gap-2 md:absolute md:inset-0 md:flex md:flex-col">
        <h3 className="text-control font-semibold text-heading">{copyPt.receipts2}</h3>
        <div className="scrollbar-subtle grid min-h-0 max-h-40 content-start gap-2 overflow-y-auto py-1 pr-4 pl-1 md:max-h-none md:flex-1">
          {props.paymentPending && <PaymentChoicesLoading />}
          {props.paymentError && (
            <ToastAlert variant="destructive">{copyPt.couldNotLoadReceipts}</ToastAlert>
          )}
          {!props.paymentPending && props.rows.length === 0 && (
            <p className="text-sm text-muted-foreground">{copyPt.noReceiptForThisStudent}</p>
          )}
          {props.rows.map((payment) => (
            <PaymentChoice
              key={payment.id}
              payment={payment}
              selected={payment.id === props.paymentId}
              disabled={props.busy || Boolean(props.attempt)}
              onSelect={() => props.onSelect(payment.id)}
            />
          ))}
          {props.hasNextPage && (
            <Button
              variant="ghost"
              size="sm"
              loading={props.fetchingNextPage}
              onClick={props.onLoadMore}
            >
              {copyPt.loadMore}
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

function ReversalPanel(props: DialogViewProps): ReactElement {
  return (
    <section
      className="min-w-0 flex-1 border-t border-border pt-4 md:min-h-64 md:border-t-0 md:border-l md:pt-0 md:pl-5"
      aria-label={copyPt.operationOnReceipt}
    >
      {(props.paymentPending || (props.optionsPending && props.paymentId)) && (
        <PaymentReversalLoading />
      )}
      {props.optionsError && (
        <ToastAlert variant="destructive">{copyPt.unableToLoadInstallments}</ToastAlert>
      )}
      {props.options && props.options.paymentEntryId === props.paymentId && (
        <PaymentReversalForm
          key={`${props.paymentId}:${props.version}`}
          studentId={props.studentId}
          asked={props.asked}
          part={props.part}
          options={props.options}
          methods={props.methods}
          methodsLoading={props.methodsLoading}
          attempt={props.attempt}
          uncertain={props.uncertain}
          onAttemptChange={props.onAttemptChange}
          onUncertainChange={props.onUncertainChange}
          onBusyChange={props.onBusyChange}
          onTouchedChange={props.onTouchedChange}
          onSaved={props.onSaved}
          onStale={props.onStale}
        />
      )}
    </section>
  );
}

function PaymentChoice({
  payment,
  selected,
  disabled,
  onSelect,
}: {
  payment: Payment;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}): ReactElement {
  return (
    <button
      type="button"
      aria-pressed={selected}
      data-payment-choice
      disabled={disabled}
      onClick={onSelect}
      className="grid w-full gap-1 rounded-md border border-border p-2.5 text-left text-caption outline-none transition-colors duration-fast ease-standard hover:bg-accent focus-visible:border-ring focus-visible:shadow-focus aria-pressed:border-primary aria-pressed:bg-accent disabled:cursor-not-allowed disabled:opacity-disabled"
    >
      <span className="flex justify-between gap-2 font-medium">
        <span className="flex min-w-0 items-start gap-1.5">
          {selected && <Check aria-hidden="true" className="size-3.5 shrink-0 text-primary" />}
          <span>{paymentInstallmentLabel(payment)}</span>
        </span>
        <span className="shrink-0 whitespace-nowrap font-numeric tabular-nums">
          {formatBRLFromCents(payment.amountCents)}
        </span>
      </span>
      <span className="text-muted-foreground">
        {formatDateOnlyBR(payment.date)} · {payment.paymentMethod.name}
      </span>
      {payment.reversals.length > 0 && (
        <span className="text-caption text-muted-foreground">
          {payment.reversals.length} {copyPt.reversalSRecorded}
        </span>
      )}
    </button>
  );
}

function paymentInstallmentLabel(payment: Payment): string {
  const sequences = [
    ...new Set(
      payment.installments
        .filter((installment) => installment.kind !== "MATERIAL")
        .map((installment) => installment.sequenceNumber),
    ),
  ].toSorted((left, right) => left - right);
  const labels: string[] = [];
  if (sequences.length > 0)
    labels.push(
      `${sequences.length === 1 ? copyPt.installment : copyPt.installments} ${sequences.join(", ")}`,
    );
  if (payment.installments.some((installment) => installment.kind === "MATERIAL"))
    labels.push(copyPt.educationalMaterial);
  return labels.join(" · ") || copyPt.receipt2;
}
