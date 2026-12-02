"use client";

import { useState, type ReactElement } from "react";
import {
  Field,
  FieldError,
  Input,
  Label,
  SegmentedControl,
  SegmentedControlItem,
} from "@lazuli/ui";
import { maskDateBR } from "~/lib/masks";
import { ExpenseAmountField } from "./expense-terms";

function DateField({
  name,
  label,
  error,
}: {
  name: string;
  label: string;
  error?: string | undefined;
}): ReactElement {
  const [value, setValue] = useState("");
  return (
    <Field className="w-32 max-w-full">
      <Label htmlFor={name}>{label}</Label>
      <Input
        id={name}
        name={name}
        size="sm"
        autoComplete="off"
        inputMode="numeric"
        placeholder="DD/MM/AAAA"
        value={value}
        invalid={Boolean(error)}
        onChange={(event) => setValue(maskDateBR(event.target.value))}
      />
      {error && <FieldError match>{error}</FieldError>}
    </Field>
  );
}

export function RecurringExpenseTerms({
  amount,
  setAmount,
  error,
}: {
  amount: number | null;
  setAmount: (amount: number | null) => void;
  error: { field: string; message: string } | null;
}): ReactElement {
  const [fixed, setFixed] = useState(true);
  const fieldError = (name: string): string | undefined =>
    error?.field === name ? error.message : undefined;
  return (
    <>
      <div className="flex flex-wrap items-start gap-3">
        <div className="w-32 max-w-full">
          <ExpenseAmountField amount={amount} setAmount={setAmount} label="Valor mensal" />
        </div>
        <DateField name="startsOn" label="Início da vigência" error={fieldError("startsOn")} />
        <DateField name="dueDate" label="1º vencimento" error={fieldError("dueDate")} />
      </div>
      <div className="flex flex-wrap items-start gap-3">
        <Field>
          <Label id="expense-end-mode">Fim da vigência</Label>
          <SegmentedControl
            aria-labelledby="expense-end-mode"
            size="sm"
            value={fixed ? "fixed" : "open"}
            onValueChange={(value) => {
              if (value) setFixed(value === "fixed");
            }}
          >
            <SegmentedControlItem type="button" value="fixed">
              Até uma data
            </SegmentedControlItem>
            <SegmentedControlItem type="button" value="open">
              Até cancelar
            </SegmentedControlItem>
          </SegmentedControl>
        </Field>
        {fixed && <DateField name="endsOn" label="Data final" error={fieldError("endsOn")} />}
      </div>
      <small className="text-muted-foreground">
        {fixed
          ? "A última competência é o mês da data final."
          : "Os primeiros 12 vencimentos ficam disponíveis ao salvar."}
      </small>
    </>
  );
}

export function ExpenseKindField({
  recurring,
  onChange,
}: {
  recurring: boolean;
  onChange: (monthly: boolean) => void;
}): ReactElement {
  return (
    <SegmentedControl
      size="sm"
      aria-label="Tipo de despesa"
      value={recurring ? "monthly" : "purchase"}
      onValueChange={(value) => {
        if (value) onChange(value === "monthly");
      }}
    >
      <SegmentedControlItem type="button" value="purchase">
        Compra
      </SegmentedControlItem>
      <SegmentedControlItem type="button" value="monthly">
        Recorrência mensal
      </SegmentedControlItem>
    </SegmentedControl>
  );
}
