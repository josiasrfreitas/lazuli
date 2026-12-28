"use client";
import type { ReactElement } from "react";
import { Field, FieldDescription, FieldError, Input, Label } from "@lazuli/ui";
import type { FinanceInstallmentRow } from "@lazuli/validators";
import { SelectControl } from "~/features/classes/form-controls";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { installmentsText, type ChargeDraft, type ChargeErrors } from "./charge-form-model";
import { DateField } from "./date-field";
import { MoneyField } from "./money-field";
import styles from "./charge-form.module.css";

const MAX_INSTALLMENTS = 24;
const MAX_DESCRIPTION = 120;

type ChargeFieldsProps = {
  kind: FinanceInstallmentRow["origin"];
  draft: ChargeDraft;
  errors: ChargeErrors;
  today: string;
  /** The fee printed in a contract is one payment without a name of its own. */
  single?: boolean;
  onChange: (patch: Partial<ChargeDraft>) => void;
};

function Description({
  kind,
  draft,
  errors,
  onChange,
}: Omit<ChargeFieldsProps, "today" | "single">): ReactElement {
  return (
    <Field name="charge-description" render={<div className={styles.wide} />}>
      <Label htmlFor="charge-description">
        {kind === "OTHER" ? copyPt.description : copyPt.descriptionOptional}
      </Label>
      <Input
        id="charge-description"
        name="charge-description"
        size="sm"
        autoComplete="off"
        maxLength={MAX_DESCRIPTION}
        placeholder={
          kind === "MATERIAL" ? copyPt.chargeBookPlaceholder : copyPt.chargeWhatPlaceholder
        }
        value={draft.description}
        invalid={Boolean(errors.description)}
        onChange={(event) => onChange({ description: event.target.value })}
      />
      <FieldError match={Boolean(errors.description)}>{errors.description}</FieldError>
    </Field>
  );
}

/** Description, amount, installments and first due date: the same for a new charge and a change. */
export function ChargeFields({
  kind,
  draft,
  errors,
  today,
  single = false,
  onChange,
}: ChargeFieldsProps): ReactElement {
  const split = installmentsText(draft);
  const counts = Math.max(MAX_INSTALLMENTS, draft.count);
  return (
    <>
      {!single && <Description {...{ kind, draft, errors, onChange }} />}
      <Field name="charge-amount">
        <Label htmlFor="charge-amount">{draft.count > 1 ? copyPt.totalValue : copyPt.amount}</Label>
        <MoneyField
          id="charge-amount"
          name="charge-amount"
          size="sm"
          value={draft.cents}
          invalid={Boolean(errors.cents)}
          onValueChange={(cents) => onChange({ cents })}
        />
        {split && <FieldDescription>{split}</FieldDescription>}
        <FieldError match={Boolean(errors.cents)}>{errors.cents}</FieldError>
      </Field>
      <Field name="charge-due">
        <Label htmlFor="charge-due">{draft.count > 1 ? copyPt.firstDueDate : copyPt.dueDate}</Label>
        <DateField
          id="charge-due"
          value={draft.firstDueDate}
          today={today}
          onChange={(firstDueDate) => onChange({ firstDueDate })}
        />
      </Field>
      {!single && (
        <SelectControl
          name="charge-installments"
          label={copyPt.installments}
          value={String(draft.count)}
          onChange={(value) => onChange({ count: Number(value) })}
          choices={Array.from({ length: counts }, (_slot, index) => ({
            value: String(index + 1),
            label:
              index === 0 ? copyPt.upfront : formatMessage(copyPt.formatInstallments, index + 1),
          }))}
        />
      )}
    </>
  );
}
