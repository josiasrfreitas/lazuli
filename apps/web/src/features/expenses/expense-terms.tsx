"use client";
import copyPt from "../../i18n/pt";
import { useState, type RefObject, type ReactElement } from "react";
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
        <ExpenseAmountField label={copyPt.totalValue} amount={amount} setAmount={setAmount} />
        <ExpenseMonthField value={competence} onChange={setCompetence} />
        <Field>
          <Label htmlFor="expense-count">{copyPt.numberOfInstallments}</Label>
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
            {installmentCount > 1 ? copyPt.value1StDueDate : copyPt.dueDate}
          </Label>
          <Input
            id="expense-due"
            name="dueDate"
            autoComplete="off"
            inputMode="numeric"
            placeholder={copyPt.ddMmYyyy}
            value={due}
            onChange={(event) => setDue(maskDateBR(event.target.value))}
          />
        </Field>
      </div>
      {installmentCount > 1 && schedule.success && (
        <ExpenseSchedulePreview rows={expenseInstallments(schedule.data)} />
      )}
    </>
  );
}

function ExpenseSchedulePreview({
  rows,
}: {
  rows: ReturnType<typeof expenseInstallments>;
}): ReactElement {
  return (
    <Table aria-label={copyPt.priorToInstallments} density="compact" className="min-w-0">
      <TableHeader>
        <TableRow interactive={false}>
          <TableHead>{copyPt.installment}</TableHead>
          <TableHead>{copyPt.dueDate}</TableHead>
          <TableHead numeric>{copyPt.amount}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row, index) => (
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
  );
}

export function ExpenseAmountField({
  amount,
  setAmount,
  label,
  error,
}: {
  amount: number | null;
  setAmount: (amount: number | null) => void;
  label: string;
  error?: string | undefined;
}): ReactElement {
  return (
    <Field>
      <Label htmlFor="expense-amount">{label}</Label>
      <CurrencyInput
        invalid={Boolean(error)}
        id="expense-amount"
        name="amount"
        autoComplete="off"
        placeholder={copyPt.r000}
        value={amount}
        onValueChange={setAmount}
      />
      {error && <FieldError match>{error}</FieldError>}
    </Field>
  );
}

export function ExpenseMonthField({
  value,
  onChange,
  label = copyPt.billingPeriod,
  first,
  error,
}: {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  first?: RefObject<HTMLInputElement | null>;
  error?: string | undefined;
}): ReactElement {
  return (
    <Field>
      <Label htmlFor="expense-month">{label}</Label>
      <Input
        id="expense-month"
        ref={first}
        invalid={Boolean(error)}
        name="competence"
        autoComplete="off"
        inputMode="numeric"
        placeholder={copyPt.mmYyyy}
        value={value}
        onChange={(event) =>
          onChange(
            event.target.value
              .replaceAll(/\D/g, "")
              .slice(0, MONTH_DIGITS)
              .replace(/^(\d{2})(\d+)/, "$1/$2"),
          )
        }
      />
      {error && <FieldError match>{error}</FieldError>}
    </Field>
  );
}
