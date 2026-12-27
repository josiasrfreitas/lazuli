"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { ContractScholarshipFields } from "./contract-scholarship-fields";
import { ContractMaterialSection } from "./contract-material-section";

import type { ReactElement } from "react";
import {
  Button,
  CurrencyInput,
  Field,
  FieldError,
  FormRow,
  Label,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@lazuli/ui";
import { Info, UserMinus, UserPlus } from "lucide-react";
import { formatBRLFromCents } from "~/lib/format";
import { maskPhoneBR } from "~/lib/masks";
import { type DocumentInput, IdentityDocuments } from "~/components/identity-documents";
import type { ContractFields } from "./contract-form-model";
import { PaymentSection } from "./contract-payment-section";
import { TextField } from "./contract-text-field";
import { ContractPayerFields } from "./contract-payer-fields";
import { ContractSelectedStudent } from "./contract-selected-student";
import { PartyPicker } from "./party-picker";
import { InlinePersonFields } from "./contract-person-fields";

const CENTS_PER_REAL = 100;

type OfferedTerms<Term> = {
  tuitionCeilingCents: number;
  maximumDiscountPct: number;
  punctualityDiscountPct: Term;
  fixedLateFeeCents?: Term;
  interestRatePctMonthly: Term;
  cancellationFeePct: Term;
};
/** What the school offers a new contract, with every term set. */
export type SchoolOffer = OfferedTerms<number>;

export type FormProps = {
  maskedDates?: boolean;
  separateScholarship?: boolean;
  fields: ContractFields;
  errors: Partial<Record<keyof ContractFields, string>>;
  offer:
    | OfferedTerms<number>
    /** The contract being renewed may have been registered without some of its terms. */
    | OfferedTerms<number | null>
    | null
    | undefined;
  preview: {
    endsOn: string;
    principalAmountCents: number;
    onTimeMonthlyCents: number;
    floorCents: number;
    installments: Array<{ sequenceNumber: number; amountCents: number; dueDate: string }>;
  } | null;
  onMonthlyAmountBlur?: (() => void) | undefined;
  allowEnrollmentFee?: boolean;
  change: (name: keyof ContractFields, value: string) => void;
};

type StudentProps = Pick<FormProps, "fields" | "errors" | "change">;

function GuardianFields(props: StudentProps): ReactElement {
  const { fields, change } = props;
  const open = fields.studentGuardianMode === "create";
  const toggle = (): void => {
    change("studentGuardianMode", open ? "" : "create");
    if (!open) return;
    change("studentGuardianName", "");
    change("studentGuardianCpf", "");
    change("studentGuardianRg", "");
    change("studentGuardianPhone", "");
    change("studentGuardianEmail", "");
  };
  return (
    <>
      <Button type="button" size="sm" variant="ghost" onClick={toggle}>
        {open ? <UserMinus aria-hidden="true" /> : <UserPlus aria-hidden="true" />}
        {open ? copyPt.removeResponsible : copyPt.addResponsible}
      </Button>
      {open && <GuardianInputs {...props} />}
    </>
  );
}

function StudentDocuments({
  fields,
  errors,
  change,
  guardian = false,
}: StudentProps & { guardian?: boolean }): ReactElement {
  const field = (
    name: "studentGuardianCpf" | "studentCpf" | "studentGuardianRg" | "studentRg",
  ): DocumentInput => ({
    name,
    value: fields[name],
    error: errors[name],
    change: (value: string) => change(name, value),
  });
  return (
    <IdentityDocuments
      cpf={field(guardian ? "studentGuardianCpf" : "studentCpf")}
      rg={field(guardian ? "studentGuardianRg" : "studentRg")}
    />
  );
}

function GuardianInputs({ fields, errors, change }: StudentProps): ReactElement {
  return (
    <div className="space-y-3">
      <FormRow columns={3}>
        <TextField
          name="studentGuardianName"
          label={copyPt.guardiansName}
          placeholder={copyPt.fullNameOfTheGuardian}
          value={fields.studentGuardianName}
          error={errors.studentGuardianName}
          onChange={(value) => change("studentGuardianName", value)}
        />
        <StudentDocuments fields={fields} errors={errors} change={change} guardian />
      </FormRow>
      <FormRow columns={2}>
        <TextField
          name="studentGuardianPhone"
          label={copyPt.telephoneOptional}
          placeholder="(00) 00000-0000"
          value={fields.studentGuardianPhone}
          error={errors.studentGuardianPhone}
          onChange={(value) => change("studentGuardianPhone", maskPhoneBR(value))}
        />
        <TextField
          name="studentGuardianEmail"
          label={copyPt.emailOptional}
          placeholder={copyPt.nameExampleCom}
          value={fields.studentGuardianEmail}
          error={errors.studentGuardianEmail}
          onChange={(value) => change("studentGuardianEmail", value)}
        />
      </FormRow>
    </div>
  );
}

export function ContractStudentField(props: StudentProps): ReactElement {
  const { fields, errors, change } = props;
  if (fields.studentMode === "existing" && fields.studentId) {
    return (
      <ContractSelectedStudent
        id={fields.studentId}
        name={fields.studentName}
        onClear={() => {
          for (const name of Object.keys(fields) as (keyof ContractFields)[]) {
            if (
              name.startsWith("student") &&
              name !== "studentMode" &&
              name !== "studentGuardianMode"
            )
              change(name, "");
          }
          change("studentMode", "existing");
          change("studentGuardianMode", "");
        }}
      />
    );
  }
  return (
    <div className="space-y-3">
      <StudentPartyPicker {...props} />
      {fields.studentMode === "create" && (
        <>
          <FormRow columns={3}>
            <TextField
              name="studentBirthDate"
              label={copyPt.dateOfBirth}
              placeholder={copyPt.ddMmYyyyLabel}
              date
              maskedDate
              value={fields.studentBirthDate}
              error={errors.studentBirthDate}
              onChange={(value) => change("studentBirthDate", value)}
            />
            <StudentDocuments {...props} />
          </FormRow>
          <InlinePersonFields {...props} kind="student" />
          <GuardianFields {...props} />
        </>
      )}
    </div>
  );
}

function StudentPartyPicker({ fields, errors, change }: StudentProps): ReactElement {
  return (
    <PartyPicker
      kind="student"
      createMode={fields.studentMode === "create"}
      draftName={fields.studentDraftName}
      value={
        fields.studentMode === "existing" && fields.studentId
          ? { id: fields.studentId, label: fields.studentName }
          : null
      }
      onChange={(option) => {
        if (option) change("studentMode", "existing");
        change("studentId", option?.id ?? "");
        change("studentName", option?.label ?? "");
      }}
      onClear={() => {
        change("studentMode", "existing");
        change("studentId", "");
        change("studentName", "");
      }}
      onSearchChange={(query) => change("studentDraftName", query)}
      onCreate={(query) => {
        change("studentMode", "create");
        change("studentDraftName", query.trim());
      }}
      error={fields.studentMode === "create" ? errors.studentDraftName : errors.studentId}
    />
  );
}

function PartiesSection({ fields, errors, change }: FormProps): ReactElement {
  const creatingPerson = fields.studentMode === "create" || fields.payerMode === "create";
  return (
    <div className="grid min-w-0 gap-3">
      <FormRow columns={creatingPerson ? 1 : 2}>
        <ContractStudentField fields={fields} errors={errors} change={change} />
        <ContractPayerFields fields={fields} errors={errors} change={change} />
      </FormRow>
    </div>
  );
}

export function TermFields({ fields, errors, change, maskedDates }: FormProps): ReactElement {
  return (
    <>
      <TextField
        name="firstDueDate"
        label={copyPt.initiation}
        placeholder={copyPt.ddMmYyyyLabel}
        date
        maskedDate={maskedDates}
        value={fields.firstDueDate}
        onChange={(value) => change("firstDueDate", value)}
        error={errors.firstDueDate}
      />
      <TextField
        name="endsOn"
        label={copyPt.endOfValidity}
        placeholder={copyPt.ddMmYyyyLabel}
        date
        maskedDate={maskedDates}
        value={fields.endsOn}
        onChange={(value) => change("endsOn", value)}
        error={errors.endsOn}
      />
      <TextField
        name="agreedOn"
        label={copyPt.dateOfAgreement}
        placeholder={copyPt.ddMmYyyyLabel}
        date
        maskedDate={maskedDates}
        value={fields.agreedOn}
        onChange={(value) => change("agreedOn", value)}
        error={errors.agreedOn}
      />
    </>
  );
}

export function PriceFields({
  fields,
  errors,
  change,
  onMonthlyAmountBlur,
}: FormProps): ReactElement {
  const [reais, centavos] = fields.monthlyAmount.replace(",", ".").split(".");
  const amount = Number(reais) * CENTS_PER_REAL + Number(centavos?.padEnd(2, "0") ?? 0);
  return (
    <Field name="monthlyAmount">
      <div className="flex items-center gap-1">
        <Label>
          {fields.scholarshipMode === "NONE"
            ? copyPt.awakenedMonthly
            : copyPt.monthlyBeforeTheScholarship}
        </Label>
        <TuitionPriceHelp />
      </div>
      <CurrencyInput
        name="monthlyAmount"
        autoComplete="off"
        size="sm"
        invalid={Boolean(errors.monthlyAmount)}
        value={fields.monthlyAmount && Number.isSafeInteger(amount) ? amount : null}
        onValueChange={(cents) =>
          change("monthlyAmount", cents === null ? "" : (cents / CENTS_PER_REAL).toFixed(2))
        }
        onBlur={onMonthlyAmountBlur}
      />
      {errors.monthlyAmount && <FieldError match>{errors.monthlyAmount}</FieldError>}
    </Field>
  );
}

function TuitionPriceHelp(): ReactElement {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={copyPt.howTheTuitionDefinesTheTotalContract}
          />
        }
      >
        <Info aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent side="top" align="start">
        <div className="grid gap-2">
          <p>{copyPt.theMostCommonPayOneMonthlyBeforeAnyScholarship}</p>
          <p>{copyPt.youCanChangeAmountInstallmentsDivideTotalOrDuration}</p>
          <p>{copyPt.exampleWithoutAScholarshipR25012MonthsR}</p>
        </div>
      </TooltipContent>
    </Tooltip>
  );
}

export function EnrollmentFeeField({ fields, errors, change }: FormProps): ReactElement {
  const cents = Math.round(Number(fields.enrollmentFee.replace(",", ".")) * CENTS_PER_REAL);
  return (
    <Field name="enrollmentFee" className="max-w-56">
      <Label>{copyPt.enrollmentFee}</Label>
      <CurrencyInput
        name="enrollmentFee"
        autoComplete="off"
        placeholder={copyPt.r000}
        size="sm"
        invalid={Boolean(errors.enrollmentFee)}
        value={fields.enrollmentFee && Number.isSafeInteger(cents) ? cents : null}
        onValueChange={(value) =>
          change("enrollmentFee", value === null ? "" : (value / CENTS_PER_REAL).toFixed(2))
        }
      />
      {errors.enrollmentFee && <FieldError match>{errors.enrollmentFee}</FieldError>}
    </Field>
  );
}

export function PunctualityField({
  fields,
  errors,
  change,
  offer,
}: FormProps): ReactElement | null {
  if (!offer || fields.scholarshipMode !== "NONE") return null;
  return (
    <TextField
      numeric
      name="punctualityDiscountPct"
      label={copyPt.punctualityDiscountPercent}
      placeholder={formatMessage(
        copyPt.formatDefault,
        (offer.punctualityDiscountPct ?? 0).toLocaleString("pt-BR"),
      )}
      value={fields.punctualityDiscountPct ?? ""}
      error={errors.punctualityDiscountPct}
      onChange={(value) => change("punctualityDiscountPct", value)}
    />
  );
}

export function ConditionsSection(props: FormProps): ReactElement {
  const { offer } = props;
  return (
    <div className="grid min-w-0 gap-3">
      <FormRow columns={2}>
        <TermFields {...props} />
        <PriceFields {...props} />
      </FormRow>
      <PunctualityField {...props} />
      {props.allowEnrollmentFee !== false && <EnrollmentFeeField {...props} />}
      {!props.separateScholarship && <ContractScholarshipFields {...props} />}
      {offer && (
        <details className="text-caption text-muted-foreground">
          <summary className="cursor-pointer">{copyPt.financialConditionsOfTheSchool}</summary>
          <p className="mt-2">
            {copyPt.reference} {formatBRLFromCents(offer.tuitionCeilingCents)}{" "}
            {copyPt.bulletMaximumDiscount} {offer.maximumDiscountPct.toLocaleString("pt-BR")}
            {copyPt.percentPunctuality}{" "}
            {(props.fields.scholarshipMode === "NONE"
              ? (offer.punctualityDiscountPct ?? 0)
              : 0
            ).toLocaleString("pt-BR")}
            {copyPt.percentInterest} {(offer.interestRatePctMonthly ?? 0).toLocaleString("pt-BR")}
            {copyPt.percentPerMonthProratedDay30MonthTerminationFee}{" "}
            {(offer.cancellationFeePct ?? 0).toLocaleString("pt-BR")}%
          </p>
        </details>
      )}
    </div>
  );
}

export function ContractFormFields(props: FormProps): ReactElement {
  return (
    <>
      <PartiesSection {...props} />
      <ConditionsSection {...props} />
      <ContractMaterialSection {...props} required />
      <PaymentSection {...props} />
    </>
  );
}
