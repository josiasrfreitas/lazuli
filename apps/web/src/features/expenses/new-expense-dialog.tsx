"use client";
import { useState, useRef, type ReactElement, type RefObject } from "react";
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
import { expenseInputSchema, type ExpenseInput } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";
import { formatDateOnlyBR, toDateOnlySaoPaulo } from "~/lib/format";
import { SupplierPaymentSummary } from "./supplier-payment-summary";
import { maskDateBR, parseDateBR } from "~/lib/masks";

import { ExpenseReasonField, type CreateReason } from "./expense-reason-field";
import { ExpenseTerms } from "./expense-terms";

const ISO_MONTH_LENGTH = "YYYY-MM".length;

export function NewExpenseDialog(): ReactElement {
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const utils = trpc.useUtils();
  const suppliers = trpc.finance.suppliers.useQuery(undefined, { enabled: open });
  const mutation = trpc.finance.createExpense.useMutation({
    onSuccess: () => {
      setOpen(false);
      void utils.finance.expenses.invalidate();
      void utils.finance.expenseFilterOptions.invalidate();
      void utils.finance.suppliers.invalidate();
      void utils.finance.payables.invalidate();
    },
  });
  const createReason = trpc.finance.createExpenseReason.useMutation({
    onSuccess: () => void utils.finance.expenseReasons.invalidate(),
  });
  const pending = mutation.isPending || createReason.isPending;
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
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent initialFocus={input}>
          <DialogHeader>
            <DialogTitle>Nova despesa</DialogTitle>
          </DialogHeader>
          {open && (
            <ExpenseForm
              firstField={input}
              suppliers={suppliers.data ?? []}
              onSave={mutation.mutate}
              createReason={createReason.mutateAsync}
              pending={pending}
              failure={
                mutation.error &&
                (mutation.error.data?.code === "BAD_REQUEST" ||
                mutation.error.data?.code === "CONFLICT"
                  ? mutation.error.message
                  : "Não foi possível salvar a despesa. Tente novamente.")
              }
              close={() => setOpen(false)}
            />
          )}
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
type FormProps = {
  firstField: RefObject<HTMLInputElement | null>;
  suppliers: { name: string }[];
  onSave: (input: ExpenseInput) => void;
  createReason: CreateReason;
  pending: boolean;
  failure: string | null;
  close: () => void;
};
export function ExpenseForm({
  firstField,
  suppliers,
  createReason,
  onSave,
  pending,
  failure,
  close,
}: FormProps): ReactElement {
  const [commandId] = useState(() => crypto.randomUUID());
  const [paid, setPaid] = useState(false);
  const [amount, setAmount] = useState<number | null>(null);
  const [error, setError] = useState<{ field: string; message: string } | null>(null);
  const { countError, dateError, formError } = expenseErrors(error);
  const submitLabel = paid ? "Confirmar compra e pagamento" : "Salvar despesa";
  return (
    <form
      className="mt-4 flex min-h-0 flex-col"
      onChange={() => setError(null)}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const result = parseExpenseForm(event.currentTarget, { commandId, amount });
        if (!result.success) {
          const issue = result.error.issues[0];
          const field = String(issue?.path[0]);
          const invalid = event.currentTarget.elements.namedItem(controlNames.get(field) ?? field);
          if (invalid instanceof HTMLElement) invalid.focus();
          setError({ field, message: fieldMessage(field, issue) });
          return;
        }
        setError(null);
        onSave(result.data);
      }}
    >
      <DialogBody>
        <fieldset className="grid min-w-0 gap-3" disabled={pending}>
          <SupplierField firstField={firstField} suppliers={suppliers} />
          <ExpenseReasonField createReason={createReason} pending={pending} />
          <ExpenseTerms amount={amount} setAmount={setAmount} countError={countError} />
          <CashPaymentFields
            amount={amount}
            paid={paid}
            onPaidChange={setPaid}
            pending={pending}
            error={dateError}
          />
          {(formError || failure) && <p role="alert">{formError || failure}</p>}
        </fieldset>
      </DialogBody>
      <DialogFooter className="flex-row flex-wrap justify-end">
        <Button type="button" variant="secondary" disabled={pending} onClick={close}>
          Cancelar
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : submitLabel}
        </Button>
      </DialogFooter>
    </form>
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

function fieldMessage(field: string, issue?: { code: string; message: string }): string {
  if (issue && (issue.code === "custom" || field === "installmentCount")) return issue.message;
  return messages.get(field) ?? "Confira os dados da despesa.";
}

function expenseErrors(error: { field: string; message: string } | null): {
  countError: string;
  dateError: string;
  formError: string;
} {
  const countError = error?.field === "installmentCount" ? error.message : "";
  const dateError = error?.field === "cashPaidOn" ? error.message : "";
  return {
    countError,
    dateError,
    formError: countError || dateError ? "" : (error?.message ?? ""),
  };
}

function parseExpenseForm(
  form: HTMLFormElement,
  { commandId, amount }: { commandId: string; amount: number | null },
): ReturnType<typeof expenseInputSchema.safeParse> {
  const data = new FormData(form);
  const due = data.get("dueDate");
  const competence = data.get("competence");
  const paidOn = data.get("paidOn");
  return expenseInputSchema.safeParse({
    commandId,
    cashPaidOn: typeof paidOn === "string" ? parseDateBR(paidOn) : undefined,
    supplierName: data.get("supplier"),
    reasonText: data.get("reason") ?? undefined,
    reasonId: data.get("reasonId") ?? undefined,
    amountCents: amount,
    installmentCount: Number(data.get("installmentCount")),
    dueDate: typeof due === "string" && parseDateBR(due),
    competence:
      typeof competence === "string" && parseDateBR("01/" + competence)?.slice(0, ISO_MONTH_LENGTH),
  });
}
