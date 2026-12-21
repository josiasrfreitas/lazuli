"use client";
import copyPt from "../../i18n/pt";
import type { ReactElement, ReactNode } from "react";
import { Field, FieldDescription, FieldError, Input, Label } from "@lazuli/ui";

import {
  displaySetting,
  floorLabel,
  isCardFeeRateInvalid,
  type SettingsErrors,
  type SettingsFields,
} from "./settings-model";
import page from "./settings-home.module.css";
import styles from "./finance-settings.module.css";

export type SettingsSectionProps = { fields: SettingsFields } & (
  | { readOnly: true }
  | {
      readOnly?: false;
      errors: SettingsErrors;
      disabled: boolean;
      onChange: (name: keyof SettingsFields, value: string) => void;
    }
);

type SettingName = Exclude<keyof SettingsFields, "materialCardFeeRates">;
type Setting = { name: SettingName; label: string; hint: string; placeholder: string };
const INSTALLMENT_OPTIONS = 12;

const TUITION: readonly Setting[] = [
  {
    name: "tuitionCeilingCents",
    label: copyPt.reference,
    hint: copyPt.financeReferenceHint,
    placeholder: "250,00",
  },
  {
    name: "maximumDiscountPct",
    label: copyPt.maximumDiscount,
    hint: copyPt.financeMaximumDiscountHint,
    placeholder: "20",
  },
];
const PUNCTUALITY: Setting = {
  name: "punctualityDiscountPct",
  label: copyPt.punctuality,
  hint: copyPt.financePunctualityHint,
  placeholder: "0",
};
const CHARGES: readonly Setting[] = [
  {
    name: "interestRatePctMonthly",
    label: copyPt.interestPerMonth,
    hint: copyPt.financeInterestHint,
    placeholder: "2",
  },
  {
    name: "fixedLateFeeCents",
    label: copyPt.contractTermsLateFee,
    hint: copyPt.financeLateFeeHint,
    placeholder: "0,00",
  },
  {
    name: "cancellationFeePct",
    label: copyPt.fineOfWithdrawal,
    hint: copyPt.financeCancellationHint,
    placeholder: "10",
  },
];
const BOOKS: readonly Setting[] = [
  {
    name: "childMaterialCashPriceCents",
    label: copyPt.childrensProgram,
    hint: copyPt.upfrontPrice,
    placeholder: "664,20",
  },
  {
    name: "adultMaterialCashPriceCents",
    label: copyPt.adult,
    hint: copyPt.upfrontPrice,
    placeholder: "734,40",
  },
];

/** The unit sits inside the field, where the reading view writes it. */
export function UnitField({
  unit,
  children,
}: {
  unit: "R$" | "%";
  children: ReactNode;
}): ReactElement {
  return (
    <span className={styles.unitField} data-unit={unit === "%" ? "after" : "before"}>
      {children}
      <span aria-hidden="true">{unit}</span>
    </span>
  );
}

/** One setting per line. Reading and editing share the line, so the value becomes a field in place. */
function SettingRow({
  setting: { name, label, hint, placeholder },
  ...props
}: SettingsSectionProps & { setting: Setting }): ReactElement {
  if (props.readOnly)
    return (
      <dl className={styles.row}>
        <dt className={page.rowLabel}>{label}</dt>
        <dd className={page.hint}>{hint}</dd>
        <dd className={styles.value}>{displaySetting(name, props.fields[name])}</dd>
      </dl>
    );
  const unit = name.endsWith("Cents") ? "R$" : "%";
  const error = props.errors[name];
  return (
    <Field name={name} disabled={props.disabled} render={<div className={styles.row} />}>
      <Label>
        {label} <span className="sr-only">({unit})</span>
      </Label>
      {/* The message takes the explanation's place, so an error does not push the lines below. */}
      {error ? <FieldError match>{error}</FieldError> : <FieldDescription>{hint}</FieldDescription>}
      <UnitField unit={unit}>
        <Input
          aria-required="true"
          autoComplete="off"
          disabled={props.disabled}
          inputMode="decimal"
          invalid={error !== undefined}
          name={name}
          placeholder={`Ex.: ${placeholder}`}
          size="compact-responsive"
          type="text"
          value={props.fields[name]}
          onChange={(event) => props.onChange(name, event.target.value)}
        />
      </UnitField>
    </Field>
  );
}

/** A result of the two lines above it: the same plain text while reading and while editing. */
function FloorRow({ fields }: { fields: SettingsFields }): ReactElement {
  const floor = floorLabel(fields);
  return (
    <div className={styles.row} data-result="">
      <p className={page.rowLabel}>{copyPt.negotiatableFloor}</p>
      <p className={page.hint}>{copyPt.financeFloorHint}</p>
      <output aria-label={copyPt.negotiatableFloor} aria-live="polite" className={styles.value}>
        <span className={styles.result} key={floor}>
          {floor}
        </span>
      </output>
    </div>
  );
}

function SettingsGroup({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <section className={styles.group}>
      <header className={styles.groupHeader}>
        <h3 className={styles.groupTitle}>{title}</h3>
        {hint && <p className={page.hint}>{hint}</p>}
      </header>
      <div className={page.card}>{children}</div>
    </section>
  );
}

function CardFeeRates(props: SettingsSectionProps): ReactElement {
  const rates = JSON.parse(props.fields.materialCardFeeRates) as Record<string, string>;
  const counts = [
    ...new Set([
      ...Array.from({ length: INSTALLMENT_OPTIONS }, (_unused, index) => index + 1),
      ...Object.keys(rates).map(Number),
    ]),
  ].toSorted((left, right) => left - right);
  const setRate = (count: number, value: string): void => {
    if (props.readOnly) return;
    const next = { ...rates };
    if (value.trim() === "") delete next[String(count)];
    else next[String(count)] = value;
    props.onChange("materialCardFeeRates", JSON.stringify(next));
  };
  const error = props.readOnly ? undefined : props.errors.materialCardFeeRates;
  return (
    <div className={styles.fees}>
      <p className={page.rowLabel}>{copyPt.financeCardFeesLabel}</p>
      {error ? (
        <p role="alert" className="text-caption text-destructive">
          {error}
        </p>
      ) : (
        <p className={page.hint}>{copyPt.financeCardFeesHint}</p>
      )}
      <div className={styles.feeGrid}>
        {counts.map((count) => (
          <CardFeeRate
            key={count}
            count={count}
            rate={rates[String(count)]}
            section={props}
            onChange={setRate}
          />
        ))}
      </div>
    </div>
  );
}

function CardFeeRate({
  count,
  rate,
  section,
  onChange,
}: {
  count: number;
  rate: string | undefined;
  section: SettingsSectionProps;
  onChange: (count: number, value: string) => void;
}): ReactElement {
  if (section.readOnly)
    return (
      <dl className={styles.fee}>
        <dt>
          {count}
          {copyPt.x}
        </dt>
        <dd className={styles.value}>{rate === undefined ? "—" : `${rate}%`}</dd>
      </dl>
    );
  // With no fee at all every field is missing one; otherwise only the wrong ones are marked.
  const none = section.fields.materialCardFeeRates === "{}";
  const invalid =
    section.errors.materialCardFeeRates !== undefined &&
    (none || (rate !== undefined && isCardFeeRateInvalid(count, rate)));
  return (
    <Field name={`materialCardFeeRates.${count}`} render={<div className={styles.fee} />}>
      <Label>
        {count}
        {copyPt.x}
      </Label>
      <UnitField unit="%">
        <Input
          name={`materialCardFeeRates.${count}`}
          type="text"
          size="compact-responsive"
          inputMode="decimal"
          autoComplete="off"
          placeholder="10"
          value={rate ?? ""}
          disabled={section.disabled}
          invalid={invalid}
          onChange={(event) => onChange(count, event.target.value)}
        />
      </UnitField>
    </Field>
  );
}

export function SettingsSections(props: SettingsSectionProps): ReactElement {
  const rows = (settings: readonly Setting[]): ReactElement[] =>
    settings.map((setting) => <SettingRow {...props} key={setting.name} setting={setting} />);
  return (
    <div className={styles.groups}>
      <SettingsGroup title={copyPt.tuitionPayment}>
        {rows(TUITION)}
        <FloorRow fields={props.fields} />
        {rows([PUNCTUALITY])}
      </SettingsGroup>
      <SettingsGroup title={copyPt.delaysAndWithdrawals}>{rows(CHARGES)}</SettingsGroup>
      <SettingsGroup hint={copyPt.financeBooksHint} title={copyPt.books}>
        {rows(BOOKS)}
      </SettingsGroup>
      <SettingsGroup title={copyPt.card}>
        <CardFeeRates {...props} />
      </SettingsGroup>
    </div>
  );
}
