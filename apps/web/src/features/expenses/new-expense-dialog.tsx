"use client";
import { useState, useRef, type ReactElement, type RefObject } from "react";
import type { RouterInputs } from "@lazuli/api";
import {
  Button,
  Checkbox,
  FieldError,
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
  Input,
  Label,
} from "@lazuli/ui";
import { expenseInputSchema } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";
import { formatDateOnlyBR, toDateOnlySaoPaulo } from "~/lib/format";
import { SupplierPaymentSummary } from "./supplier-payment-summary";
import { maskDateBR, parseDateBR } from "~/lib/masks";

import { ExpenseReasonField, type CreateReason } from "./expense-reason-field";
import { ExpenseKindField, RecurringExpenseTerms } from "./recurring-expense-terms";
import { ExpenseTerms } from "./expense-terms";

const ISO_MONTH_LENGTH = "YYYY-MM".length;
type ExpenseCommand = RouterInputs["finance"]["createExpense"];
type ExpenseRecovery = {
  submission: ExpenseCommand;
  retryFocus: RefObject<HTMLButtonElement | null>;
  discard: () => void;
};

export function NewExpenseDialog(): ReactElement {
  const [open, setOpen] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState<ExpenseCommand | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const retry = useRef<HTMLButtonElement>(null);
  const utils = trpc.useUtils();
  const suppliers = trpc.finance.suppliers.useQuery(undefined, { enabled: open });
  const mutation = trpc.finance.createExpense.useMutation({
    onSuccess: () => {
      setUnconfirmed(null);
      setOpen(false);
      refreshExpenseLists(utils);
    },
    onError: (error, submitted) => {
      const indeterminate = !error.data || error.data.code === "INTERNAL_SERVER_ERROR";
      if (indeterminate && submitted.commandId) {
        setUnconfirmed(submitted);
        requestAnimationFrame(() => retry.current?.focus());
      } else {
        setUnconfirmed(null);
      }
    },
  });
  const createReason = trpc.finance.createExpenseReason.useMutation({
    onSuccess: () => void utils.finance.expenseReasons.invalidate(),
  });
  const pending = mutation.isPending || createReason.isPending;
  const recovery = unconfirmed && {
    submission: unconfirmed,
    retryFocus: retry,
    discard: () => {
      setUnconfirmed(null);
      setOpen(false);
      mutation.reset();
      refreshExpenseLists(utils);
    },
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) {
          mutation.reset();
          setOpen(next);
        }
      }}
    >
      <DialogTrigger render={<Button size="sm" />}>Nova despesa</DialogTrigger>
      <DialogPortal keepMounted={unconfirmed !== null}>
        <DialogBackdrop />
        <DialogContent initialFocus={unconfirmed ? retry : input}>
          <DialogHeader>
            <DialogTitle>Nova despesa</DialogTitle>
          </DialogHeader>
          {(open || unconfirmed) && (
            <ExpenseForm
              firstField={input}
              suppliers={suppliers.data ?? []}
              onSave={mutation.mutate}
              createReason={createReason.mutateAsync}
              pending={pending}
              recovery={recovery}
              failure={expenseFailure(mutation.error)}
              close={() => setOpen(false)}
            />
          )}
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

function refreshExpenseLists(utils: ReturnType<typeof trpc.useUtils>): void {
  void utils.finance.expenses.invalidate();
  void utils.finance.expenseFilterOptions.invalidate();
  void utils.finance.suppliers.invalidate();
  void utils.finance.payables.invalidate();
}

function expenseFailure(
  error: ReturnType<typeof trpc.finance.createExpense.useMutation>["error"],
): string | null {
  if (!error) return null;
  return error.data?.code === "BAD_REQUEST" || error.data?.code === "CONFLICT"
    ? error.message
    : "Não foi possível salvar a despesa. Tente novamente.";
}

type FormProps = {
  firstField: RefObject<HTMLInputElement | null>;
  suppliers: { name: string }[];
  onSave: (input: ExpenseCommand) => void;
  createReason: CreateReason;
  pending: boolean;
  failure: string | null;
  close: () => void;
  recovery?: ExpenseRecovery | null;
};
export function ExpenseForm({
  firstField,
  suppliers,
  createReason,
  onSave,
  pending,
  failure,
  close,
  recovery,
}: FormProps): ReactElement {
  const [commandId] = useState(() => crypto.randomUUID());
  const [recurring, setRecurring] = useState(false);
  const [paid, setPaid] = useState(false);
  const [amount, setAmount] = useState<number | null>(null);
  const [error, setError] = useState<{ field: string; message: string } | null>(null);
  const { countError, dateError, formError } = expenseErrors(error, recurring);
  return (
    <form
      className="mt-4 flex min-h-0 flex-col"
      onChange={() => setError(null)}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        if (recovery) {
          onSave(recovery.submission);
          return;
        }
        const result = parseExpenseForm(event.currentTarget, { commandId, amount });
        if (!result.success) {
          setError(focusExpenseIssue(event.currentTarget, result.error.issues[0]));
          return;
        }
        setError(null);
        onSave(result.data);
      }}
    >
      <DialogBody>
        <fieldset className="grid min-w-0 gap-3" disabled={pending || Boolean(recovery)}>
          <SupplierField firstField={firstField} suppliers={suppliers} />
          <ExpenseReasonField createReason={createReason} pending={pending} />
          <ExpenseKindField
            recurring={recurring}
            onChange={(monthly) => {
              setRecurring(monthly);
              setPaid(false);
              setError(null);
            }}
          />
          {recurring ? (
            <RecurringExpenseTerms amount={amount} setAmount={setAmount} error={error} />
          ) : (
            <PurchaseTerms
              amount={amount}
              setAmount={setAmount}
              countError={countError}
              paid={paid}
              onPaidChange={setPaid}
              pending={pending}
              error={dateError}
            />
          )}
          <ExpenseFeedback formError={formError} failure={failure} retrying={Boolean(recovery)} />
        </fieldset>
      </DialogBody>
      <ExpenseConfirmation
        pending={pending}
        close={close}
        label={expenseSubmitLabel({ paid, retrying: Boolean(recovery) })}
        recovery={recovery}
      />
    </form>
  );
}

function PurchaseTerms({
  setAmount,
  countError,
  ...cash
}: Parameters<typeof CashPaymentFields>[0] &
  Pick<Parameters<typeof ExpenseTerms>[0], "setAmount" | "countError">): ReactElement {
  return (
    <>
      <ExpenseTerms amount={cash.amount} setAmount={setAmount} countError={countError} />
      <CashPaymentFields {...cash} />
    </>
  );
}

function ExpenseFeedback({
  formError,
  failure,
  retrying,
}: Pick<FormProps, "failure"> & {
  formError: string;
  retrying: boolean;
}): ReactElement | null {
  const message = retrying
    ? "O envio pode já estar em Despesas. Verifique a confirmação ou confira a lista antes de lançar de novo."
    : formError || failure;
  return message ? <p role="alert">{message}</p> : null;
}

function expenseSubmitLabel({ paid, retrying }: { paid: boolean; retrying: boolean }): string {
  if (retrying) return "Verificar confirmação";
  return paid ? "Confirmar compra e pagamento" : "Salvar despesa";
}

function ExpenseConfirmation({
  pending,
  close,
  label,
  recovery,
}: Pick<FormProps, "pending" | "close"> & {
  label: string;
  recovery: FormProps["recovery"];
}): ReactElement {
  return (
    <DialogFooter className="flex-row flex-wrap justify-end">
      {recovery && (
        <Button type="button" variant="ghost" disabled={pending} onClick={recovery.discard}>
          Descartar envio
        </Button>
      )}
      <Button type="button" variant="secondary" disabled={pending} onClick={close}>
        Cancelar
      </Button>
      <Button type="submit" disabled={pending} ref={recovery?.retryFocus}>
        {pending ? "Salvando…" : label}
      </Button>
    </DialogFooter>
  );
}
function SupplierField({
  firstField,
  suppliers,
}: Pick<FormProps, "firstField" | "suppliers">): ReactElement {
  return (
    <Field>
      <Label htmlFor="expense-supplier">Fornecedor</Label>
      <Input
        ref={firstField}
        id="expense-supplier"
        name="supplier"
        autoComplete="off"
        placeholder="Selecione ou digite o nome"
        list="expense-suppliers"
        maxLength={200}
      />
      <datalist id="expense-suppliers">
        {suppliers.map((supplier) => (
          <option key={supplier.name} value={supplier.name} />
        ))}
      </datalist>
    </Field>
  );
}

function CashPaymentFields({
  amount,
  paid,
  onPaidChange,
  pending,
  error,
}: {
  amount: number | null;
  paid: boolean;
  onPaidChange: (paid: boolean) => void;
  pending: boolean;
  error: string;
}): ReactElement {
  const [paidOn, setPaidOn] = useState(() => formatDateOnlyBR(toDateOnlySaoPaulo(new Date())));
  return (
    <>
      <Field>
        <div className="flex items-center gap-2">
          <Checkbox
            id="expense-paid"
            checked={paid}
            disabled={pending}
            onCheckedChange={onPaidChange}
          />
          <Label htmlFor="expense-paid">Compra já paga em dinheiro</Label>
        </div>
      </Field>
      {paid && (
        <>
          <Field>
            <Label htmlFor="expense-paid-on">Data do pagamento</Label>
            <Input
              id="expense-paid-on"
              name="paidOn"
              size="sm"
              className="max-w-32"
              autoComplete="off"
              inputMode="numeric"
              placeholder="DD/MM/AAAA"
              value={paidOn}
              invalid={Boolean(error)}
              onChange={(event) => setPaidOn(maskDateBR(event.target.value))}
            />
            {error && <FieldError match>{error}</FieldError>}
          </Field>
          <SupplierPaymentSummary totalCents={amount ?? 0} remainingCents={0} />
        </>
      )}
    </>
  );
}

const messages = new Map(
  Object.entries({
    supplierName: "Informe o nome do fornecedor.",
    reasonId: "Selecione um motivo ou escolha Outro.",
    reasonText: "Descreva o motivo da despesa.",
    amountCents: "Informe um valor válido maior que zero.",
    startsOn: "Informe uma data de início válida.",
    endsOn: "Informe uma data final válida.",
    competence: "Informe a competência no formato MM/AAAA.",
    cashPaidOn: "Informe uma data de pagamento válida.",
    dueDate: "Informe um vencimento válido no formato DD/MM/AAAA.",
  }),
);
const controlNames = new Map(
  Object.entries({
    supplierName: "supplier",
    reasonText: "reason",
    reasonId: "reasonSearch",
    amountCents: "amount",
    cashPaidOn: "paidOn",
  }),
);

function focusExpenseIssue(
  form: HTMLFormElement,
  issue?: { path: (string | number)[]; code: string; message: string },
): { field: string; message: string } {
  const field = String(issue?.path.at(-1));
  const control = form.elements.namedItem(controlNames.get(field) ?? field);
  if (control instanceof HTMLElement) control.focus();
  return { field, message: fieldMessage(field, issue) };
}

function fieldMessage(field: string, issue?: { code: string; message: string }): string {
  if (issue && (issue.code === "custom" || field === "installmentCount")) return issue.message;
  return messages.get(field) ?? "Confira os dados da despesa.";
}

function expenseErrors(
  error: { field: string; message: string } | null,
  recurring: boolean,
): {
  countError: string;
  dateError: string;
  formError: string;
} {
  if (!error) return { countError: "", dateError: "", formError: "" };
  const inline = recurring ? ["startsOn", "dueDate", "endsOn"] : ["installmentCount", "cashPaidOn"];
  return {
    countError: error.field === "installmentCount" ? error.message : "",
    dateError: error.field === "cashPaidOn" ? error.message : "",
    formError: inline.includes(error.field) ? "" : error.message,
  };
}

function parseExpenseForm(
  form: HTMLFormElement,
  { commandId, amount }: { commandId: string; amount: number | null },
): ReturnType<typeof expenseInputSchema.safeParse> {
  const data = new FormData(form);
  const recurrence = readRecurrence(data);
  const firstMonth = recurrence
    ? recurrence.startsOn
    : parseDateBR("01/" + formText(data, "competence"));
  return expenseInputSchema.safeParse({
    recurrence,
    commandId,
    cashPaidOn: data.has("paidOn") ? parseDateBR(formText(data, "paidOn")) : undefined,
    supplierName: data.get("supplier"),
    reasonText: data.get("reason") ?? undefined,
    reasonId: data.get("reasonId") ?? undefined,
    amountCents: amount,
    installmentCount: Number(data.get("installmentCount") ?? 1),
    dueDate: parseDateBR(formText(data, "dueDate")),
    competence: firstMonth?.slice(0, ISO_MONTH_LENGTH),
  });
}

function readRecurrence(
  data: FormData,
): { startsOn: string | null; endsOn: string | null } | undefined {
  if (!data.has("startsOn")) return undefined;
  return {
    startsOn: parseDateBR(formText(data, "startsOn")),
    // A present but invalid end date must fail validation, even when the field is empty.
    endsOn: data.has("endsOn") ? (parseDateBR(formText(data, "endsOn")) ?? "") : null,
  };
}

function formText(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
}
