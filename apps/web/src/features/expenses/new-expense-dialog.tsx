"use client";
import { useState, useRef, type ReactElement, type RefObject } from "react";
import {
  Button,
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
  Input,
  Label,
} from "@lazuli/ui";
import { expenseInputSchema, type ExpenseInput } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";
import { maskDateBR, parseDateBR } from "~/lib/masks";

const MONTH_DIGITS = 6;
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
      void utils.finance.suppliers.invalidate();
      void utils.finance.payables.invalidate();
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!mutation.isPending) {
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
              pending={mutation.isPending}
              failed={mutation.isError}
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
  pending: boolean;
  failed: boolean;
  close: () => void;
};
export function ExpenseForm({
  firstField,
  suppliers,
  onSave,
  pending,
  failed,
  close,
}: FormProps): ReactElement {
  const [amount, setAmount] = useState<number | null>(null);
  const [error, setError] = useState("");
  return (
    <form
      className="mt-4 flex min-h-0 flex-col"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const data = new FormData(event.currentTarget);
        const due = data.get("dueDate");
        const competence = data.get("competence");
        const result = expenseInputSchema.safeParse({
          supplierName: data.get("supplier"),
          reasonText: data.get("reason"),
          amountCents: amount,
          dueDate: typeof due === "string" && parseDateBR(due),
          competence:
            typeof competence === "string" &&
            parseDateBR("01/" + competence)?.slice(0, ISO_MONTH_LENGTH),
        });
        if (!result.success) {
          const field = result.error.issues[0]?.path[0];
          const messages: Record<string, string> = {
            supplierName: "Informe o nome do fornecedor.",
            reasonText: "Descreva o motivo da despesa.",
            amountCents: "Informe um valor válido maior que zero.",
            competence: "Informe a competência no formato MM/AAAA.",
            dueDate: "Informe um vencimento válido no formato DD/MM/AAAA.",
          };
          setError(messages[String(field)] ?? "Confira os dados da despesa.");
          return;
        }
        setError("");
        onSave(result.data);
      }}
    >
      <DialogBody>
        <div className="grid gap-3">
          <SupplierAndReason firstField={firstField} suppliers={suppliers} />
          <ExpenseTerms amount={amount} setAmount={setAmount} />
          {(error || failed) && (
            <p role="alert">{error || "Não foi possível salvar a despesa. Tente novamente."}</p>
          )}
        </div>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="secondary" disabled={pending} onClick={close}>
          Cancelar
        </Button>
        <Button type="submit" disabled={pending}>
          Salvar despesa
        </Button>
      </DialogFooter>
    </form>
  );
}
function SupplierAndReason({
  firstField,
  suppliers,
}: Pick<FormProps, "firstField" | "suppliers">): ReactElement {
  return (
    <>
      {" "}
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
      <Field>
        <Label htmlFor="expense-reason">Motivo · Outro</Label>
        <Input
          id="expense-reason"
          name="reason"
          autoComplete="off"
          maxLength={500}
          placeholder="Descreva o motivo"
        />
      </Field>
    </>
  );
}
function ExpenseTerms({
  amount,
  setAmount,
}: {
  amount: number | null;
  setAmount: (amount: number | null) => void;
}): ReactElement {
  const [due, setDue] = useState("");
  const [competence, setCompetence] = useState("");
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Field>
        <Label htmlFor="expense-amount">Valor</Label>
        <CurrencyInput
          id="expense-amount"
          name="amount"
          autoComplete="off"
          placeholder="R$ 0,00"
          value={amount}
          onValueChange={setAmount}
        />
      </Field>
      <Field>
        <Label htmlFor="expense-month">Competência</Label>
        <Input
          id="expense-month"
          name="competence"
          autoComplete="off"
          inputMode="numeric"
          placeholder="MM/AAAA"
          value={competence}
          onChange={(event) =>
            setCompetence(
              event.target.value
                .replaceAll(/\D/g, "")
                .slice(0, MONTH_DIGITS)
                .replace(/^(\d{2})(\d+)/, "$1/$2"),
            )
          }
        />
      </Field>
      <Field>
        <Label htmlFor="expense-due">Vencimento</Label>
        <Input
          id="expense-due"
          name="dueDate"
          autoComplete="off"
          inputMode="numeric"
          placeholder="DD/MM/AAAA"
          value={due}
          onChange={(event) => setDue(maskDateBR(event.target.value))}
        />
      </Field>
    </div>
  );
}
