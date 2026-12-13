"use client";
import copyPt from "../../i18n/pt";
import { useRef, useState, type ReactElement, type FormEvent, type RefObject } from "react";
import type { ChangeExpenseRecurrence } from "@lazuli/validators";
import {
  Button,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
  Field,
  FormSection,
  Label,
  SegmentedControl,
  SegmentedControlItem,
} from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { ExpenseAmountField, ExpenseMonthField } from "./expense-terms";

type Action = ChangeExpenseRecurrence["action"];
type Target = { expenseId: string; action: Action };

export function ChangeRecurrenceDialog({
  expenseId,
  action,
  description,
  onSaved,
}: Target & {
  description: string;
  onSaved: (notice: string) => void;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  const utils = trpc.useUtils();
  const mutation = trpc.finance.changeExpenseRecurrence.useMutation({
    onSuccess: () => {
      setOpen(false);
      onSaved(action === "end" ? copyPt.recurrenceIsComplete : copyPt.valueReset);
      void utils.finance.payables.invalidate();
      void utils.finance.expenses.invalidate();
    },
  });
  const title = action === "end" ? copyPt.endRecurrence : copyPt.resetValue;
  return (
    <Dialog
      open={open}
      onOpenChange={(next, event) => {
        if (mutation.isPending) event.cancel();
        else {
          mutation.reset();
          setOpen(next);
        }
      }}
    >
      <DialogTrigger render={<Button size="sm" variant="ghost" />}>{title}</DialogTrigger>
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent initialFocus={first} showCloseButton={!mutation.isPending}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {open && (
            <RecurrenceForm
              expenseId={expenseId}
              action={action}
              first={first}
              pending={mutation.isPending}
              failure={mutation.error?.message}
              submit={mutation.mutate}
              close={() => setOpen(false)}
            />
          )}
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

type FormProps = Target & {
  first: RefObject<HTMLInputElement | null>;
  pending: boolean;
  failure: string | undefined;
  submit: (input: ChangeExpenseRecurrence) => void;
  close: () => void;
};

export function RecurrenceForm({
  expenseId,
  action,
  first,
  pending,
  failure,
  submit,
  close,
}: FormProps): ReactElement {
  const [month, setMonth] = useState("");
  const [amount, setAmount] = useState<number | null>(null);
  const [scope, setScope] = useState<"month" | "following">("month");
  const [invalid, setInvalid] = useState<"month" | "amount" | null>(null);
  const ending = action === "end";
  function confirm(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (pending) return;
    if (!/^(0[1-9]|1[0-2])\/\d{4}$/.test(month)) {
      setInvalid("month");
      first.current?.focus();
      return;
    }
    const competence = month.split("/").toReversed().join("-");
    if (ending) submit({ expenseId, competence, action });
    else if (amount && amount > 0)
      submit({ expenseId, competence, action, amountCents: amount, scope });
    else {
      setInvalid("amount");
      event.currentTarget.querySelector<HTMLInputElement>('[name="amount"]')?.focus();
    }
  }
  return (
    <form noValidate onSubmit={confirm}>
      <DialogBody>
        <FormSection title={ending ? copyPt.endOfValidity : copyPt.newAmountOfTheInstallment}>
          <div className="flex flex-wrap items-start gap-3">
            <div className="w-32 max-w-full">
              <ExpenseMonthField
                first={first}
                label={ending ? copyPt.lastMonthDue : copyPt.billingPeriod}
                value={month}
                onChange={(next) => {
                  setMonth(next);
                  setInvalid(null);
                }}
                error={invalid === "month" ? copyPt.enterTheMonthAndYear : undefined}
              />
            </div>
            {!ending && (
              <div className="w-32 max-w-full">
                <ExpenseAmountField
                  label={copyPt.newValue}
                  error={invalid === "amount" ? copyPt.enterAPositiveValue : undefined}
                  amount={amount}
                  setAmount={(next) => {
                    setAmount(next);
                    setInvalid(null);
                  }}
                />
              </div>
            )}
          </div>
          {!ending && <AdjustmentScope scope={scope} setScope={setScope} />}
          <p className="text-muted-foreground">
            {ending
              ? copyPt.subsequentUnpaidPaymentsWillOutForecastHistoryWillPreserved
              : copyPt.installmentsWithPreviousPaymentsRetainTheirOriginalAmounts}
          </p>
          {failure && <p role="alert">{failure}</p>}
        </FormSection>
      </DialogBody>
      <ConfirmationFooter ending={ending} pending={pending} close={close} />
    </form>
  );
}

function AdjustmentScope({
  scope,
  setScope,
}: {
  scope: "month" | "following";
  setScope: (scope: "month" | "following") => void;
}): ReactElement {
  return (
    <Field>
      <Label id="change-scope">{copyPt.applyReadjustment}</Label>
      <SegmentedControl
        aria-labelledby="change-scope"
        wrap
        size="sm"
        value={scope}
        onValueChange={(next) => {
          if (next === "month" || next === "following") setScope(next);
        }}
      >
        <SegmentedControlItem type="button" value="month">
          {copyPt.onlyThisMonth}
        </SegmentedControlItem>
        <SegmentedControlItem type="button" value="following">
          {copyPt.fromThisMonthOn}
        </SegmentedControlItem>
      </SegmentedControl>
    </Field>
  );
}

function ConfirmationFooter({
  ending,
  pending,
  close,
}: {
  ending: boolean;
  pending: boolean;
  close: () => void;
}): ReactElement {
  return (
    <DialogFooter>
      <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={close}>
        {copyPt.cancel}
      </Button>
      <Button
        type="submit"
        size="sm"
        variant={ending ? "destructive" : "primary"}
        disabled={pending}
      >
        {ending ? copyPt.confirmClosing : copyPt.confirmReadjustment}
      </Button>
    </DialogFooter>
  );
}
