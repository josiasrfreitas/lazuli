"use client";
import copyPt from "../../i18n/pt";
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
        placeholder={copyPt.ddMmYyyy}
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
          <ExpenseAmountField amount={amount} setAmount={setAmount} label={copyPt.monthlyAmount} />
        </div>
        <DateField name="startsOn" label={copyPt.initiation} error={fieldError("startsOn")} />
        <DateField name="dueDate" label={copyPt.value1StDueDate} error={fieldError("dueDate")} />
      </div>
      <div className="flex flex-wrap items-start gap-3">
        <Field>
          <Label id="expense-end-mode">{copyPt.endOfValidity}</Label>
          <SegmentedControl
            aria-labelledby="expense-end-mode"
            size="sm"
            value={fixed ? "fixed" : "open"}
            onValueChange={(value) => {
              if (value) setFixed(value === "fixed");
            }}
          >
            <SegmentedControlItem type="button" value="fixed">
              {copyPt.untilADate}
            </SegmentedControlItem>
            <SegmentedControlItem type="button" value="open">
              {copyPt.untilYouCancel}
            </SegmentedControlItem>
          </SegmentedControl>
        </Field>
        {fixed && <DateField name="endsOn" label={copyPt.finalDate} error={fieldError("endsOn")} />}
      </div>
      <small className="text-muted-foreground">
        {fixed
          ? copyPt.lastCompetencyMonthFinalDate
          : copyPt.theFirst12DueDatesAreAvailableWhenSaving}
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
      aria-label={copyPt.typeOfExpense}
      value={recurring ? "monthly" : "purchase"}
      onValueChange={(value) => {
        if (value) onChange(value === "monthly");
      }}
    >
      <SegmentedControlItem type="button" value="purchase">
        {copyPt.purchase}
      </SegmentedControlItem>
      <SegmentedControlItem type="button" value="monthly">
        {copyPt.monthlyRecurrence}
      </SegmentedControlItem>
    </SegmentedControl>
  );
}
