"use client";

import { useRef, useState, type ReactElement, type RefObject } from "react";
import type { RouterOutputs } from "@lazuli/api";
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
import { SupplierPaymentSummary } from "./supplier-payment-summary";

export type Payable = RouterOutputs["finance"]["payables"]["rows"][number];

export function SupplierPaymentDialog({
  rows,
  onPaid,
  successFocus,
}: {
  rows: Payable[];
  onPaid: (amount: number) => void;
  successFocus: RefObject<HTMLSpanElement | null>;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | false | null>(null);
  const methods = trpc.finance.paymentMethods.useQuery(undefined, { enabled: open });
  const [proofTarget, setProofTarget] = useState<SupplierProofTarget | null>(null);
  const registration = useSupplierPaymentRegistration(({ id, input, attach }) => {
    const total = input.allocations.reduce((sum, allocation) => sum + allocation.amountCents, 0);
    if (attach)
      setProofTarget({
        id,
        supplier: rows[0]?.supplier ?? "Fornecedor",
        description: `${formatDateOnlyBR(input.paidOn)} · ${money(total)}`,
      });
    returnFocus.current = attach ? false : successFocus.current;
    setOpen(false);
    onPaid(total);
  });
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
          Registrar pagamento
        </DialogTrigger>
        <DialogPortal>
          <DialogBackdrop />
          <DialogContent initialFocus={first} finalFocus={() => returnFocus.current}>
            <DialogHeader>
              <DialogTitle>Registrar pagamento</DialogTitle>
            </DialogHeader>
            {open && (
              <SupplierPaymentForm
                rows={rows}
                first={first}
                methods={methods.data ?? []}
                methodsFailed={methods.isError}
                retryMethods={() => void methods.refetch()}
                pending={registration.pending}
                failure={registration.failure}
                submit={registration.submit}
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

function useSupplierPaymentRegistration(
  onSaved: (payment: { id: string; input: SupplierPaymentInput; attach: boolean }) => void,
): Pick<FormProps, "pending" | "failure" | "submit"> & { reset: () => void } {
  const utils = trpc.useUtils();
  const save = trpc.finance.recordSupplierPayment.useMutation({
    onSettled: () => {
      void utils.finance.payables.invalidate();
    },
    onSuccess: () => {
      void utils.finance.supplierPaymentHistory.invalidate();
    },
  });
  const code = save.error?.data?.code;
  let failure = "";
  if (save.error)
    failure =
      code === "CONFLICT" || code === "BAD_REQUEST"
        ? save.error.message
        : "Não foi possível confirmar o pagamento. Tente novamente.";
  return {
    pending: save.isPending,
    failure,
    reset: save.reset,
    submit: (input, attach) =>
      save.mutate(input, { onSuccess: ({ id }) => onSaved({ id, input, attach }) }),
  };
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
export function SupplierPaymentForm({
  rows,
  first,
  methods,
  methodsFailed,
  retryMethods,
  pending,
  failure,
  submit,
  close,
}: FormProps): ReactElement {
  const [attach, setAttach] = useState(false);
  const [paymentId] = useState(() => crypto.randomUUID());
  const [date, setDate] = useState(() => formatDateOnlyBR(toDateOnlySaoPaulo(new Date())));
  const [method, setMethod] = useState<string | null>(null);
  const [amounts, setAmounts] = useState<Record<string, number | null>>(() =>
    Object.fromEntries(rows.map((row) => [row.id, row.openCents])),
  );
  const [invalid, setInvalid] = useState("");
  const total = rows.reduce((sum, row) => sum + (amounts[row.id] ?? 0), 0);
  const available = rows.reduce((sum, row) => sum + row.openCents, 0);
  const chooseMethod = (value: string | null) => {
    setInvalid("");
    setMethod(value);
  };
  const methodTrigger = useRef<HTMLButtonElement>(null);
  return (
    <form
      noValidate
      className="mt-3 flex min-h-0 flex-col"
      onSubmit={(event) => {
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
      }}
    >
      <DialogBody>
        <div className="grid gap-3">
          <FormSection title={rows[0]?.supplier ?? "Fornecedor"}>
            {rows.map((row, index) => {
              const amount = amounts[row.id] ?? 0;
              return (
                <div
                  key={row.id}
                  className="grid grid-cols-[minmax(0,1fr)_minmax(6rem,8rem)] items-end gap-x-3 gap-y-1 border-b border-border pb-2"
                >
                  <div className="min-w-0 break-words text-caption">
                    <p className="font-semibold">{row.reason}</p>
                    <p>Vence em {formatDateOnlyBR(row.dueDate)}</p>
                    <p>Em aberto {money(row.openCents)}</p>
                  </div>
                  <Field>
                    <Label htmlFor={row.id}>Valor a pagar</Label>
                    <CurrencyInput
                      size="sm"
                      id={row.id}
                      name={`valor-${row.id}`}
                      autoComplete="off"
                      ref={index === 0 ? first : undefined}
                      disabled={pending}
                      invalid={invalid === row.id}
                      aria-label={`Valor a pagar por ${row.reason}, vencimento ${formatDateOnlyBR(row.dueDate)}`}
                      value={amounts[row.id] ?? null}
                      onValueChange={(next) => {
                        setInvalid("");
                        setAmounts((prev) => ({ ...prev, [row.id]: next }));
                      }}
                    />
                    {invalid === row.id && (
                      <FieldError match>
                        Informe um valor maior que zero e até {money(row.openCents)}.
                      </FieldError>
                    )}
                  </Field>
                  <p
                    aria-live="polite"
                    className="col-span-full text-right text-caption text-muted-foreground"
                  >
                    Saldo restante {amount <= row.openCents ? money(row.openCents - amount) : "—"}
                  </p>
                </div>
              );
            })}
          </FormSection>
          <div className="grid items-start gap-3 sm:grid-cols-[7.5rem_minmax(0,1fr)]">
            <Field>
              <Label htmlFor="supplier-paid-on">Data do pagamento</Label>
              <Input
                size="sm"
                className="max-w-32"
                id="supplier-paid-on"
                name="paidOn"
                autoComplete="off"
                inputMode="numeric"
                placeholder="DD/MM/AAAA"
                value={date}
                invalid={invalid === "date"}
                disabled={pending}
                onChange={(e) => {
                  setInvalid("");
                  setDate(maskDateBR(e.target.value));
                }}
              />
              {invalid === "date" && <FieldError match>Informe uma data válida.</FieldError>}
            </Field>
            <Field>
              <Label id="supplier-method-label">Forma de pagamento</Label>
              {methods.length > 0 && methods.length <= 5 ? (
                <SegmentedControl
                  aria-labelledby="supplier-method-label"
                  size="sm"
                  wrap
                  disabled={pending}
                  value={method}
                  invalid={invalid === "method"}
                  onValueChange={chooseMethod}
                >
                  {methods.map((m, i) => (
                    <SegmentedControlItem
                      key={m.code}
                      ref={i === 0 ? methodTrigger : undefined}
                      value={m.code}
                      type="button"
                    >
                      {m.name}
                    </SegmentedControlItem>
                  ))}
                </SegmentedControl>
              ) : (
                <Select
                  name="method"
                  items={methods.map((m) => ({ value: m.code, label: m.name }))}
                  value={method}
                  onValueChange={chooseMethod}
                >
                  <SelectTrigger
                    size="sm"
                    ref={methodTrigger}
                    aria-labelledby="supplier-method-label"
                    aria-invalid={invalid === "method"}
                    disabled={pending || methods.length === 0}
                  >
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    {methods.map((m) => (
                      <SelectItem value={m.code} key={m.code}>
                        {m.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {methodsFailed && (
                <Button size="sm" variant="ghost" type="button" onClick={retryMethods}>
                  Recarregar formas
                </Button>
              )}
              {invalid === "method" && <FieldError match>Selecione uma forma.</FieldError>}
            </Field>
          </div>
          <Field>
            <div className="flex items-center gap-2">
              <Checkbox
                checked={attach}
                disabled={pending}
                onCheckedChange={(checked) => setAttach(checked === true)}
              />
              <Label>Anexar comprovante após registrar</Label>
            </div>
          </Field>
          <SupplierPaymentSummary
            totalCents={total}
            remainingCents={
              rows.some((row) => (amounts[row.id] ?? 0) > row.openCents) ? null : available - total
            }
          />
          {failure && (
            <p role="alert" className="text-caption text-destructive">
              {failure}
            </p>
          )}
        </div>
      </DialogBody>
      <DialogFooter className="flex-row flex-wrap justify-end">
        <Button size="sm" variant="secondary" type="button" disabled={pending} onClick={close}>
          Cancelar
        </Button>
        <Button size="sm" type="submit" disabled={pending}>
          {pending ? "Registrando…" : "Confirmar pagamento"}
        </Button>
      </DialogFooter>
    </form>
  );
}
