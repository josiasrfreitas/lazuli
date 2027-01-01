"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactElement,
  type RefObject,
} from "react";
import {
  Button,
  Checkbox,
  CurrencyInput,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
  Field,
  FieldError,
  FormSection,
  InlineSkeleton,
  Input,
  Label,
  SegmentedControl,
  SegmentedControlItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@lazuli/ui";
import type { SupplierPaymentInput } from "@lazuli/validators";
import { formatBRLFromCents as money, formatDateOnlyBR, toDateOnlySaoPaulo } from "~/lib/format";
import { maskDateBR, parseDateBR } from "~/lib/masks";
import { trpc } from "~/lib/trpc";

import { SupplierProofDialog, type SupplierProofTarget } from "./supplier-payment-proof";
import { SupplierPaymentRecovery } from "./supplier-payment-recovery";
import { SupplierPaymentSummary } from "./supplier-payment-summary";
import { useCurrentPayables, type CurrentPayables } from "./use-current-payables";
import {
  paymentTotal,
  useSupplierPaymentRegistration,
  type Payable,
  type SupplierPaymentAttempt,
} from "./use-supplier-payment-registration";

type PaymentDialogProps = {
  rows: Payable[];
  onPaid: (amount: number) => void;
  onConflict: (message: string) => void;
  successFocus: RefObject<HTMLSpanElement | null>;
};

export function SupplierPaymentDialog({
  rows,
  onPaid,
  onConflict,
  successFocus,
}: PaymentDialogProps): ReactElement {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | false | null>(null);
  const [proofTarget, setProofTarget] = useState<SupplierProofTarget | null>(null);
  const registration = useSupplierPaymentRegistration({
    rows,
    onSaved: (payment) => {
      const total = paymentTotal(payment.input);
      if (payment.attach) setProofTarget(proofTargetOf(payment));
      returnFocus.current = payment.attach ? false : successFocus.current;
      setOpen(false);
      onPaid(total);
    },
    onConflict: (message) => {
      returnFocus.current = successFocus.current;
      setOpen(false);
      onConflict(message);
    },
  });
  const { first, retry } = useContentFocus(registration.unanswered !== undefined);
  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (registration.pending) return;
          if (next) returnFocus.current = trigger.current;
          registration.reset();
          setOpen(next);
        }}
      >
        <DialogTrigger ref={trigger} disabled={rows.length === 0} render={<Button size="sm" />}>
          {copyPt.registerPayment}
        </DialogTrigger>
        <DialogPortal>
          <DialogBackdrop />
          <DialogContent
            initialFocus={() => retry.current ?? first.current}
            finalFocus={() => returnFocus.current}
          >
            <DialogHeader>
              <DialogTitle>{copyPt.registerPayment}</DialogTitle>
            </DialogHeader>
            {open && (
              <PaymentDialogContent
                rows={rows}
                first={first}
                retry={retry}
                registration={registration}
                close={() => setOpen(false)}
              />
            )}
          </DialogContent>
        </DialogPortal>
      </Dialog>
      {proofTarget && (
        <SupplierProofDialog
          target={proofTarget}
          close={() => {
            setProofTarget(null);
            successFocus.current?.focus();
          }}
        />
      )}
    </>
  );
}

function proofTargetOf({
  id,
  input,
  rows,
}: SupplierPaymentAttempt & { id: string }): SupplierProofTarget {
  return {
    id,
    supplier: rows[0]?.supplier ?? copyPt.supplier,
    description: `${formatDateOnlyBR(input.paidOn)} · ${money(paymentTotal(input))}`,
  };
}

/** The form and the recovery take each other's place while the dialog stays open. */
function useContentFocus(recovering: boolean): {
  first: RefObject<HTMLInputElement | null>;
  retry: RefObject<HTMLButtonElement | null>;
} {
  const first = useRef<HTMLInputElement>(null);
  const retry = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    (retry.current ?? first.current)?.focus();
  }, [recovering]);
  return { first, retry };
}

function PaymentDialogContent({
  rows,
  first,
  retry,
  registration,
  close,
}: Pick<FormProps, "rows" | "first" | "close"> & {
  retry: RefObject<HTMLButtonElement | null>;
  registration: ReturnType<typeof useSupplierPaymentRegistration>;
}): ReactElement {
  const methods = trpc.finance.paymentMethods.useQuery();
  const { unanswered, outdated, pending, failure, submit, startAnother } = registration;
  const current = useCurrentPayables(rows, outdated);
  if (unanswered)
    return (
      <SupplierPaymentRecovery
        attempt={unanswered}
        methods={methods.data ?? []}
        retry={retry}
        pending={pending}
        failure={failure}
        onRepeat={() => submit(unanswered)}
        onAnother={startAnother}
      />
    );
  return (
    <SupplierPaymentForm
      {...current}
      first={first}
      pending={pending}
      failure={failure}
      submit={(input, attach) => {
        const paid = new Set(input.allocations.map(({ installmentId }) => installmentId));
        submit({ input, attach, rows: current.rows.filter(({ id }) => paid.has(id)) });
      }}
      close={close}
      methods={methods.data ?? []}
      methodsFailed={methods.isError}
      retryMethods={() => void methods.refetch()}
    />
  );
}

type FormProps = CurrentPayables & {
  first: RefObject<HTMLInputElement | null>;
  methods: { code: string; name: string }[];
  methodsFailed: boolean;
  retryMethods: () => void;
  pending: boolean;
  failure: string;
  submit: (input: SupplierPaymentInput, attach: boolean) => void;
  close: () => void;
};
type PaymentAmounts = Record<string, number | null>;
type AmountChange = { id: string; amount: number | null };
type PaymentFormState = {
  attach: boolean;
  method: string | null;
  date: string;
  amounts: PaymentAmounts;
  invalid: string;
  /** Nothing can be sent without knowing the balance, or with nothing left to pay. */
  blocked: boolean;
  settled: boolean;
  total: number | null;
  remaining: number | null;
  methodTrigger: RefObject<HTMLButtonElement | null>;
  onAmountChange: (change: AmountChange) => void;
  onMethodChange: (value: string | null) => void;
  onDateChange: (value: string) => void;
  onAttachChange: (value: boolean) => void;
  confirm: (event: FormEvent<HTMLFormElement>) => void;
};

function useSupplierPaymentForm({
  rows,
  balance,
  pending,
  submit,
}: Pick<FormProps, "rows" | "balance" | "pending" | "submit">): PaymentFormState {
  const [attach, setAttach] = useState(false);
  const [paymentId] = useState(() => crypto.randomUUID());
  const [date, setDate] = useState(() => formatDateOnlyBR(toDateOnlySaoPaulo(new Date())));
  const [method, setMethod] = useState<string | null>(null);
  const [typed, setTyped] = useState<PaymentAmounts>({});
  const [invalid, setInvalid] = useState("");
  const ready = balance === "ready";
  const { amounts, payable, total, remaining } = paymentAmounts(ready ? rows : [], typed);
  const settled = ready && payable.length === 0;
  const blocked = !ready || settled;
  const methodTrigger = useRef<HTMLButtonElement>(null);
  function confirm(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (pending || blocked) return;
    const paidOn = parseDateBR(date);
    const invalidRow = payable.find(
      (row) => !amounts[row.id] || (amounts[row.id] ?? 0) > row.openCents,
    );
    if (invalidRow) {
      setInvalid(invalidRow.id);
      event.currentTarget
        .querySelector<HTMLInputElement>(`[name="valor-${invalidRow.id}"]`)
        ?.focus();
      return;
    }
    if (!paidOn) {
      setInvalid("date");
      event.currentTarget.querySelector<HTMLInputElement>('[name="paidOn"]')?.focus();
      return;
    }
    if (!method) {
      setInvalid("method");
      methodTrigger.current?.focus();
      return;
    }
    const allocations = payable.map((row) => ({
      installmentId: row.id,
      amountCents: amounts[row.id] ?? 0,
    }));
    submit({ paymentId, paidOn, method, allocations }, attach);
  }
  return {
    attach,
    method,
    date,
    amounts,
    invalid,
    blocked,
    settled,
    total: ready ? total : null,
    remaining: ready ? remaining : null,
    methodTrigger,
    confirm,
    onAmountChange: ({ id, amount }) => {
      setInvalid("");
      setTyped((prev) => ({ ...prev, [id]: amount }));
    },
    onDateChange: (value) => {
      setInvalid("");
      setDate(value);
    },
    onMethodChange: (value) => {
      setInvalid("");
      setMethod(value);
    },
    onAttachChange: setAttach,
  };
}

/** What is typed wins; the rest starts from the open balance. */
function paymentAmounts(
  rows: Payable[],
  typed: PaymentAmounts,
): { amounts: PaymentAmounts; payable: Payable[]; total: number; remaining: number | null } {
  const payable = rows.filter(({ openCents }) => openCents > 0);
  const amounts: PaymentAmounts = Object.fromEntries(
    payable.map(({ id, openCents }) => [id, id in typed ? (typed[id] ?? null) : openCents]),
  );
  const total = payable.reduce((sum, { id }) => sum + (amounts[id] ?? 0), 0);
  const exceeded = payable.some(({ id, openCents }) => (amounts[id] ?? 0) > openCents);
  const available = payable.reduce((sum, { openCents }) => sum + openCents, 0);
  return { amounts, payable, total, remaining: exceeded ? null : available - total };
}

export function SupplierPaymentForm(props: FormProps): ReactElement {
  const { rows, first, methods, methodsFailed, retryMethods, pending, failure, close } = props;
  const { balance, retryBalance } = props;
  const {
    attach,
    date,
    method,
    amounts,
    invalid,
    blocked,
    settled,
    total,
    remaining,
    methodTrigger,
    onAmountChange,
    onDateChange,
    onMethodChange,
    onAttachChange,
    confirm,
  } = useSupplierPaymentForm(props);
  return (
    <form noValidate className="mt-3 flex min-h-0 flex-col" onSubmit={confirm}>
      <DialogBody>
        <div className="grid gap-3">
          <PaymentAmountsSection
            rows={rows}
            balance={balance}
            first={first}
            pending={pending}
            amounts={amounts}
            invalid={invalid}
            onAmountChange={onAmountChange}
          />
          <BalanceNotice balance={balance} settled={settled} retryBalance={retryBalance} />
          <div className="grid items-start gap-3 sm:grid-cols-[7.5rem_minmax(0,1fr)]">
            <PaymentDateField
              date={date}
              pending={pending}
              invalid={invalid === "date"}
              onDateChange={onDateChange}
            />
            <PaymentMethodField
              methods={methods}
              methodsFailed={methodsFailed}
              retryMethods={retryMethods}
              pending={pending}
              invalid={invalid === "method"}
              method={method}
              methodTrigger={methodTrigger}
              onMethodChange={onMethodChange}
            />
          </div>
          <Field>
            <div className="flex items-center gap-2">
              <Checkbox
                checked={attach}
                disabled={pending}
                onCheckedChange={(checked) => onAttachChange(checked === true)}
              />
              <Label>{copyPt.attachProofAfterRegistration}</Label>
            </div>
          </Field>
          <SupplierPaymentSummary totalCents={total} remainingCents={remaining} />
          {failure && (
            <p role="alert" className="text-caption text-destructive">
              {failure}
            </p>
          )}
        </div>
      </DialogBody>
      <PaymentConfirmation pending={pending} blocked={blocked} balance={balance} close={close} />
    </form>
  );
}

function BalanceNotice({
  balance,
  settled,
  retryBalance,
}: Pick<FormProps, "balance" | "retryBalance"> &
  Pick<PaymentFormState, "settled">): ReactElement | null {
  if (balance === "failed")
    return (
      <div role="alert" className="flex flex-wrap items-center gap-x-3 text-caption">
        <p className="text-destructive">{copyPt.supplierBalanceFailed}</p>
        <Button size="sm" variant="secondary" type="button" onClick={retryBalance}>
          {copyPt.tryAgain}
        </Button>
      </div>
    );
  if (!settled) return null;
  return (
    <p role="status" className="text-caption">
      {copyPt.supplierBalanceSettled}
    </p>
  );
}

function PaymentConfirmation({
  pending,
  blocked,
  balance,
  close,
}: Pick<FormProps, "pending" | "balance" | "close"> &
  Pick<PaymentFormState, "blocked">): ReactElement {
  const label = balance === "loading" ? copyPt.supplierBalanceLoading : copyPt.confirmPayment;
  return (
    <DialogFooter className="flex-row flex-wrap justify-end">
      <Button size="sm" variant="secondary" type="button" disabled={pending} onClick={close}>
        {copyPt.cancel}
      </Button>
      <Button size="sm" type="submit" disabled={pending || blocked}>
        {pending ? copyPt.registeringEllipsis : label}
      </Button>
    </DialogFooter>
  );
}

function PaymentAmountsSection({
  rows,
  balance,
  first,
  pending,
  amounts,
  invalid,
  onAmountChange,
}: Pick<FormProps, "rows" | "balance" | "first" | "pending"> &
  Pick<PaymentFormState, "amounts" | "invalid" | "onAmountChange">): ReactElement {
  return (
    <FormSection title={rows[0]?.supplier ?? copyPt.supplier}>
      {rows.map((row, index) => {
        const amount = amounts[row.id] ?? 0;
        const ready = balance === "ready";
        return (
          <div
            key={row.id}
            className="grid grid-cols-[minmax(0,1fr)_minmax(6rem,8rem)] items-end gap-x-3 gap-y-1 border-b border-border pb-2"
          >
            <div className="min-w-0 break-words text-caption">
              <p className="font-semibold">{row.reason}</p>
              <p>
                {copyPt.dueIn} {formatDateOnlyBR(row.dueDate)}
              </p>
              <p>
                {copyPt.outstanding} <OpenBalance balance={balance} openCents={row.openCents} />
              </p>
            </div>
            <Field>
              <Label htmlFor={row.id}>{copyPt.valueToBePaid}</Label>
              <CurrencyInput
                size="sm"
                id={row.id}
                name={`valor-${row.id}`}
                autoComplete="off"
                ref={index === 0 ? first : undefined}
                // Read-only keeps the focus here, so the balance arrives already selected.
                readOnly={!ready || row.openCents === 0}
                disabled={pending}
                invalid={invalid === row.id}
                aria-label={formatMessage(
                  copyPt.formatAmountDueForDue,
                  row.reason,
                  formatDateOnlyBR(row.dueDate),
                )}
                value={amounts[row.id] ?? null}
                onValueChange={(next) => onAmountChange({ id: row.id, amount: next })}
              />
              {invalid === row.id && (
                <FieldError match>
                  {copyPt.enterValueGreaterThanZeroAndUpTo} {money(row.openCents)}.
                </FieldError>
              )}
            </Field>
            <p
              aria-live="polite"
              className="col-span-full text-right text-caption text-muted-foreground"
            >
              {copyPt.balanceRemaining}{" "}
              {ready && amount <= row.openCents ? money(row.openCents - amount) : "—"}
            </p>
          </div>
        );
      })}
    </FormSection>
  );
}

function OpenBalance({
  balance,
  openCents,
}: Pick<FormProps, "balance"> & { openCents: number }): ReactElement {
  if (balance === "loading") return <InlineSkeleton shape="block" className="w-16" />;
  return <>{balance === "ready" ? money(openCents) : "—"}</>;
}

function PaymentDateField({
  date,
  pending,
  invalid,
  onDateChange,
}: Pick<PaymentFormState, "date" | "onDateChange"> & {
  pending: boolean;
  invalid: boolean;
}): ReactElement {
  return (
    <Field>
      <Label htmlFor="supplier-paid-on">{copyPt.dateOfPayment}</Label>
      <Input
        size="sm"
        className="max-w-32"
        id="supplier-paid-on"
        name="paidOn"
        autoComplete="off"
        inputMode="numeric"
        placeholder={copyPt.ddMmYyyy}
        value={date}
        invalid={invalid}
        disabled={pending}
        onChange={(event) => onDateChange(maskDateBR(event.target.value))}
      />
      {invalid && <FieldError match>{copyPt.enterAValidDate}</FieldError>}
    </Field>
  );
}

const MAX_SEGMENTED_METHODS = 5;

function PaymentMethodField({
  methods,
  methodsFailed,
  retryMethods,
  pending,
  invalid,
  method,
  methodTrigger,
  onMethodChange,
}: Pick<FormProps, "methods" | "methodsFailed" | "retryMethods" | "pending"> &
  Pick<PaymentFormState, "method" | "methodTrigger" | "onMethodChange"> & {
    invalid: boolean;
  }): ReactElement {
  return (
    <Field>
      <Label id="supplier-method-label">{copyPt.paymentMethod}</Label>
      {methods.length > 0 && methods.length <= MAX_SEGMENTED_METHODS ? (
        <SegmentedControl
          aria-labelledby="supplier-method-label"
          size="sm"
          wrap
          disabled={pending}
          value={method}
          invalid={invalid}
          onValueChange={onMethodChange}
        >
          {methods.map((item, index) => (
            <SegmentedControlItem
              key={item.code}
              ref={index === 0 ? methodTrigger : undefined}
              value={item.code}
              type="button"
            >
              {item.name}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      ) : (
        <Select
          name="method"
          items={methods.map((item) => ({ value: item.code, label: item.name }))}
          value={method}
          onValueChange={onMethodChange}
        >
          <SelectTrigger
            size="sm"
            ref={methodTrigger}
            aria-labelledby="supplier-method-label"
            aria-invalid={invalid}
            disabled={pending || methods.length === 0}
          >
            <SelectValue placeholder={copyPt.select} />
          </SelectTrigger>
          <SelectContent>
            {methods.map((item) => (
              <SelectItem value={item.code} key={item.code}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {methodsFailed && (
        <Button size="sm" variant="ghost" type="button" onClick={retryMethods}>
          {copyPt.reloadShapes}
        </Button>
      )}
      {invalid && <FieldError match>{copyPt.selectAShape}</FieldError>}
    </Field>
  );
}
