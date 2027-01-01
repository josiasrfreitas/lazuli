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
  const { unanswered, pending, failure, submit, startAnother } = registration;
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
      rows={rows}
      first={first}
      pending={pending}
      failure={failure}
      submit={(input, attach) => submit({ input, attach, rows })}
      close={close}
      methods={methods.data ?? []}
      methodsFailed={methods.isError}
      retryMethods={() => void methods.refetch()}
    />
  );
}

type FormProps = {
  rows: Payable[];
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
  total: number;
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
  pending,
  submit,
}: Pick<FormProps, "rows" | "pending" | "submit">): PaymentFormState {
  const [attach, setAttach] = useState(false);
  const [paymentId] = useState(() => crypto.randomUUID());
  const [date, setDate] = useState(() => formatDateOnlyBR(toDateOnlySaoPaulo(new Date())));
  const [method, setMethod] = useState<string | null>(null);
  const [amounts, setAmounts] = useState<PaymentAmounts>(() =>
    Object.fromEntries(rows.map((row) => [row.id, row.openCents])),
  );
  const [invalid, setInvalid] = useState("");
  const total = rows.reduce((sum, row) => sum + (amounts[row.id] ?? 0), 0);
  const available = rows.reduce((sum, row) => sum + row.openCents, 0);
  const methodTrigger = useRef<HTMLButtonElement>(null);
  function confirm(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (pending) return;
    const paidOn = parseDateBR(date);
    const invalidRow = rows.find(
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
    const allocations = rows.map((row) => ({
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
    total,
    methodTrigger,
    confirm,
    remaining: rows.some((row) => (amounts[row.id] ?? 0) > row.openCents)
      ? null
      : available - total,
    onAmountChange: ({ id, amount }) => {
      setInvalid("");
      setAmounts((prev) => ({ ...prev, [id]: amount }));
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

export function SupplierPaymentForm(props: FormProps): ReactElement {
  const { rows, first, methods, methodsFailed, retryMethods, pending, failure, close } = props;
  const {
    attach,
    date,
    method,
    amounts,
    invalid,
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
            first={first}
            pending={pending}
            amounts={amounts}
            invalid={invalid}
            onAmountChange={onAmountChange}
          />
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
      <PaymentConfirmation pending={pending} close={close} />
    </form>
  );
}

function PaymentConfirmation({
  pending,
  close,
}: Pick<FormProps, "pending" | "close">): ReactElement {
  return (
    <DialogFooter className="flex-row flex-wrap justify-end">
      <Button size="sm" variant="secondary" type="button" disabled={pending} onClick={close}>
        {copyPt.cancel}
      </Button>
      <Button size="sm" type="submit" disabled={pending}>
        {pending ? copyPt.registeringEllipsis : copyPt.confirmPayment}
      </Button>
    </DialogFooter>
  );
}

function PaymentAmountsSection({
  rows,
  first,
  pending,
  amounts,
  invalid,
  onAmountChange,
}: Pick<FormProps, "rows" | "first" | "pending"> &
  Pick<PaymentFormState, "amounts" | "invalid" | "onAmountChange">): ReactElement {
  return (
    <FormSection title={rows[0]?.supplier ?? copyPt.supplier}>
      {rows.map((row, index) => {
        const amount = amounts[row.id] ?? 0;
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
                {copyPt.outstanding} {money(row.openCents)}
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
              {amount <= row.openCents ? money(row.openCents - amount) : "—"}
            </p>
          </div>
        );
      })}
    </FormSection>
  );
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
