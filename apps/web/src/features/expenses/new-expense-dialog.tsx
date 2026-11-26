"use client";
import { useState, useRef, type ReactElement, type RefObject } from "react";
import {
  Button,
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
import { parseDateBR } from "~/lib/masks";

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
  createReason: CreateReason;
  pending: boolean;
  failed: boolean;
  close: () => void;
};
export function ExpenseForm({
  firstField,
  suppliers,
  createReason,
  onSave,
  pending,
  failed,
  close,
}: FormProps): ReactElement {
  const [amount, setAmount] = useState<number | null>(null);
  const [error, setError] = useState<{ field: string; message: string } | null>(null);
  const countError = error?.field === "installmentCount" ? error.message : "";
  return (
    <form
      className="mt-4 flex min-h-0 flex-col"
      onChange={() => setError(null)}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const data = new FormData(event.currentTarget);
        const due = data.get("dueDate");
        const competence = data.get("competence");
        const result = expenseInputSchema.safeParse({
          supplierName: data.get("supplier"),
          reasonText: data.get("reason") ?? undefined,
          reasonId: data.get("reasonId") ?? undefined,
          amountCents: amount,
          installmentCount: Number(data.get("installmentCount")),
          dueDate: typeof due === "string" && parseDateBR(due),
          competence:
            typeof competence === "string" &&
            parseDateBR("01/" + competence)?.slice(0, ISO_MONTH_LENGTH),
        });
        if (!result.success) {
          const issue = result.error.issues[0];
          const field = issue?.path[0];
          const messages: Record<string, string> = {
            supplierName: "Informe o nome do fornecedor.",
            reasonId: "Selecione um motivo ou escolha Outro.",
            reasonText: "Descreva o motivo da despesa.",
            amountCents: "Informe um valor válido maior que zero.",
            competence: "Informe a competência no formato MM/AAAA.",
            dueDate: "Informe um vencimento válido no formato DD/MM/AAAA.",
          };
          if (field === "installmentCount") {
            event.currentTarget
              .querySelector<HTMLInputElement>('[name="installmentCount"]')
              ?.focus();
          }
          setError({
            field: String(field),
            message:
              issue && (issue.code === "custom" || field === "installmentCount")
                ? issue.message
                : (messages[String(field)] ?? "Confira os dados da despesa."),
          });
          return;
        }
        setError(null);
        onSave(result.data);
      }}
    >
      <DialogBody>
        <div className="grid gap-3">
          <SupplierField firstField={firstField} suppliers={suppliers} />
          <ExpenseReasonField createReason={createReason} pending={pending} />
          <ExpenseTerms amount={amount} setAmount={setAmount} countError={countError} />
          {((error && !countError) || failed) && (
            <p role="alert">
              {error?.message || "Não foi possível salvar a despesa. Tente novamente."}
            </p>
          )}
        </div>
      </DialogBody>
      <DialogFooter className="flex-row flex-wrap justify-end">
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
