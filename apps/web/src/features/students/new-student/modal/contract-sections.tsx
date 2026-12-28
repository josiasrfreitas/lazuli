"use client";

import { Button, Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@lazuli/ui";
import { Info } from "lucide-react";
import type { ReactElement } from "react";

import {
  boundedInstallmentInput,
  durationFromDates,
  type ContractFields,
} from "~/features/contracts/contract-form-model";
import { FirstDueNotice } from "~/features/contracts/first-due-notice";
import { validatePrice } from "~/features/contracts/new-contract-state";
import motion from "~/features/shared/form-motion.module.css";
import { formatBRLFromCents as money } from "~/lib/format";
import { formatMessage } from "../../../../i18n/format-message";
import copyPt from "../../../../i18n/pt";
import type { EnrollmentModel } from "../new-student-dialog";
import type { ContractDraft } from "./contract-draft";
import {
  ChoiceField,
  DateField,
  MoneyField,
  Row,
  Section,
  TextField,
  Value,
  type Fold,
} from "./fields";
import { monthsText, termGist, tuitionGist, tuitionOutcome } from "./summary-model";

const percent = (value: number): string => `${value.toLocaleString("pt-BR")}%`;
const CENTS = 100;
const PERCENT_TEXT = /^\d{0,3}(?:,\d{0,4})?$/u;
const SCHOLARSHIPS = [
  { id: "NONE", label: copyPt.noScholarship },
  { id: "PARTIAL", label: copyPt.partial },
  { id: "FULL", label: copyPt.full },
] as const;
type Scholarship = (typeof SCHOLARSHIPS)[number]["id"];

type SectionProps = {
  model: EnrollmentModel;
  draft: ContractDraft;
  fold: Omit<Fold, "summary">;
};

export function TermSection({ model, fold }: SectionProps): ReactElement {
  const { fields, errors, change } = model.contract;
  const months = monthsText(fields);
  const date = (
    name: "firstDueDate" | "endsOn" | "agreedOn" | "billingFirstDueDate",
  ): { name: string; value: string; error: string | undefined; onChange: (v: string) => void } => ({
    name,
    value: fields[name] ?? "",
    error: errors[name],
    onChange: (value) => change(name, value),
  });
  return (
    <Section
      fold={{ ...fold, summary: termGist(fields) }}
      note={months ? <Value>{months}</Value> : null}
      title={copyPt.effectivePeriod}
    >
      <Row>
        <DateField {...date("firstDueDate")} label={copyPt.home} />
        <DateField {...date("endsOn")} label={copyPt.end} />
        <DateField {...date("agreedOn")} label={copyPt.dateOfAgreement} />
        <DateField {...date("billingFirstDueDate")} label={copyPt.value1StDueDate} />
      </Row>
      <FirstDueNotice due={fields.billingFirstDueDate} fields={fields} />
    </Section>
  );
}

function SchoolConditions({ model }: { model: EnrollmentModel }): ReactElement | null {
  const offer = model.offer.data;
  if (!offer) return null;
  const punctuality =
    model.contract.fields.scholarshipMode === "NONE" ? offer.punctualityDiscountPct : 0;
  const conditions = [
    [copyPt.referenceMonth, money(offer.tuitionCeilingCents)],
    [copyPt.maximumDiscount, percent(offer.maximumDiscountPct)],
    [copyPt.standardPunctuation, percent(punctuality)],
    [
      copyPt.interestCharges,
      formatMessage(copyPt.formatPerMonth2, percent(offer.interestRatePctMonthly)),
    ],
    [copyPt.rescissoryFine, percent(offer.cancellationFeePct)],
  ] as const;
  return (
    <Popover>
      <PopoverTrigger render={<Button className="-mr-3" size="sm" type="button" variant="ghost" />}>
        <Info aria-hidden="true" />
        {copyPt.schoolConditions}
      </PopoverTrigger>
      <PopoverContent align="end" size="md">
        <PopoverTitle>{copyPt.schoolConditions}</PopoverTitle>
        <dl className="mt-3 grid gap-2">
          {conditions.map(([term, value]) => (
            <div className="flex justify-between gap-4" key={term}>
              <dt className="text-muted-foreground">{term}</dt>
              <dd className="font-medium tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-caption text-muted-foreground">
          {copyPt.interestIsProportionalToTheDaysOverdueWithA}
        </p>
      </PopoverContent>
    </Popover>
  );
}

/** Punctuality and scholarship exclude each other: one percent field, with the name that applies. */
function PercentField({ model }: { model: EnrollmentModel }): ReactElement | null {
  const { fields, errors, change } = model.contract;
  if (fields.scholarshipMode === "FULL") return null;
  const partial = fields.scholarshipMode === "PARTIAL";
  const name = partial ? "scholarshipPct" : "punctualityDiscountPct";
  const standard = model.offer.data?.punctualityDiscountPct.toLocaleString("pt-BR") ?? "0";
  return (
    <TextField
      error={errors[name]}
      inputMode="decimal"
      key={name}
      label={partial ? copyPt.percentage : copyPt.punctuality}
      name={name}
      onChange={(raw) => {
        const text = raw.replace(".", ",");
        if (PERCENT_TEXT.test(text)) change(name, text);
      }}
      placeholder={partial ? "50" : formatMessage(copyPt.formatDefault, standard)}
      suffix="%"
      value={fields[name]}
    />
  );
}

/** As many installments as months, unless someone agrees on another number. */
function CountField({ model }: { model: EnrollmentModel }): ReactElement {
  const { fields, errors, change } = model.contract;
  const full = fields.scholarshipMode === "FULL";
  const duration = durationFromDates(fields);
  const standard = Number.isInteger(duration) && duration > 0 ? String(duration) : "";
  const count = fields.paymentPlan === "special" ? fields.installmentCount : standard;
  return (
    <TextField
      disabled={full}
      error={full ? undefined : errors.installmentCount}
      inputMode="numeric"
      label={copyPt.installments}
      name="installmentCount"
      onChange={(value) => {
        const next = boundedInstallmentInput(value);
        change("installmentCount", next);
        change("paymentPlan", next === standard ? "common" : "special");
      }}
      placeholder="12"
      value={full ? "0" : count}
    />
  );
}

function AmountField({ model }: { model: EnrollmentModel }): ReactElement {
  const { contract } = model;
  const amount = contract.fields.monthlyAmount.trim();
  return (
    <MoneyField
      error={contract.errors.monthlyAmount}
      label={copyPt.amount}
      name="monthlyAmount"
      onBlur={() => validatePrice(contract)}
      onChange={(cents) =>
        contract.change("monthlyAmount", cents === null ? "" : (cents / CENTS).toFixed(2))
      }
      value={amount ? Math.round(Number(amount.replace(",", ".")) * CENTS) : null}
    />
  );
}

export function TuitionSection({ model, draft, fold }: SectionProps): ReactElement {
  const { fields, errors, change } = model.contract;
  const scholarship = fields.scholarshipMode as Scholarship;
  const outcome = tuitionOutcome({ fields, offer: model.offer.data, preview: draft.preview });
  const agreement: keyof ContractFields = "scholarshipAgreement";
  return (
    <Section
      action={<SchoolConditions model={model} />}
      fold={{
        ...fold,
        summary: tuitionGist({ fields, offer: model.offer.data, preview: draft.preview }),
      }}
      note={outcome ? <Value>{outcome}</Value> : null}
      title={copyPt.tuitionPayment}
    >
      <Row>
        <AmountField model={model} />
        <CountField model={model} />
        <ChoiceField
          label={copyPt.scholarship}
          onChange={(mode) => change("scholarshipMode", mode)}
          options={SCHOLARSHIPS}
          span={scholarship === "FULL" ? "s6" : "s3"}
          value={scholarship}
        />
        <PercentField model={model} />
      </Row>
      {scholarship === "NONE" ? null : (
        <div className={motion.enter}>
          <Row>
            <TextField
              error={errors[agreement]}
              label={copyPt.scholarshipAgreement}
              maxLength={5000}
              name={agreement}
              onChange={(value) => change(agreement, value)}
              placeholder={copyPt.conditionsAgreedForTheScholarship}
              span="s12"
              value={fields[agreement]}
            />
          </Row>
        </div>
      )}
    </Section>
  );
}
