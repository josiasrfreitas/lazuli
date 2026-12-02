"use client";

import { useState, type ReactElement } from "react";
import { expenseInstallments } from "@lazuli/domain";
import { expenseScheduleSchema } from "@lazuli/validators";
import {
  CurrencyInput,
  Field,
  FieldError,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@lazuli/ui";
import { formatBRLFromCents, formatDateOnlyBR } from "~/lib/format";
import { maskDateBR, parseDateBR } from "~/lib/masks";

const MONTH_DIGITS = 6;

export function ExpenseTerms({
  amount,
  setAmount,
  countError,
}: {
  countError: string;
  amount: number | null;
  setAmount: (amount: number | null) => void;
}): ReactElement {
  const [due, setDue] = useState("");
  const [competence, setCompetence] = useState("");
  const [count, setCount] = useState("1");
  const installmentCount = Number(count);
  const schedule = expenseScheduleSchema.safeParse({
    amountCents: amount,
    dueDate: parseDateBR(due),
    installmentCount,
  });
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <ExpenseAmountField label="Valor total" amount={amount} setAmount={setAmount} />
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
          <Label htmlFor="expense-count">Nº de parcelas</Label>
          <Input
            invalid={Boolean(countError)}
            id="expense-count"
            name="installmentCount"
            autoComplete="off"
            inputMode="numeric"
            placeholder="1"
            value={count}
            onChange={(event) => setCount(event.target.value)}
          />
          {countError && <FieldError match>{countError}</FieldError>}
        </Field>
        <Field>
          <Label htmlFor="expense-due">
            {installmentCount > 1 ? "1º vencimento" : "Vencimento"}
          </Label>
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
      {installmentCount > 1 && schedule.success && (
        <Table aria-label="Prévia das parcelas" density="compact" className="min-w-0">
          <TableHeader>
            <TableRow interactive={false}>
              <TableHead>Parcela</TableHead>
              <TableHead>Vencimento</TableHead>
              <TableHead numeric>Valor</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {expenseInstallments(schedule.data).map((row, index) => (
              <TableRow key={row.dueDate} interactive={false}>
                <TableCell>{index + 1}</TableCell>
                <TableCell className="font-numeric tabular-nums">
                  {formatDateOnlyBR(row.dueDate)}
                </TableCell>
                <TableCell numeric className="font-numeric">
                  {formatBRLFromCents(row.amountCents)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}

export function ExpenseAmountField({
  amount,
  setAmount,
  label,
}: {
  amount: number | null;
  setAmount: (amount: number | null) => void;
  label: string;
}): ReactElement {
  return (
    <Field>
      <Label htmlFor="expense-amount">{label}</Label>
      <CurrencyInput
        id="expense-amount"
        name="amount"
        autoComplete="off"
        placeholder="R$ 0,00"
        value={amount}
        onValueChange={setAmount}
      />
    </Field>
  );
}
