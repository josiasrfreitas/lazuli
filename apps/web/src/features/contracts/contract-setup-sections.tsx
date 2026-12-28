"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { ReactElement, ReactNode } from "react";
import { FirstDueNotice } from "./first-due-notice";
import { BookScheduleSummary } from "./book-schedule";
import { parseDateBR } from "~/lib/masks";
import { contractBooks } from "./semester-books";
import {
  Button,
  Field,
  FieldError,
  FormSection,
  Input,
  Label,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@lazuli/ui";
import { Info } from "lucide-react";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import {
  ContractStudentField,
  EnrollmentFeeField,
  PriceFields,
  PunctualityField,
  TermFields,
  type FormProps,
} from "./contract-form-fields";
import {
  boundedInstallmentInput,
  contractPeriodLabel,
  durationFromDates,
  termPercent,
  writesLateTerms,
} from "./contract-form-model";
import { TextField } from "./contract-text-field";
import { ContractScholarshipFields } from "./contract-scholarship-fields";
import { ContractPayerFields } from "./contract-payer-fields";
import { MaterialQuoteSummary, type SetupMaterial } from "./contract-setup-material";
import {
  onTimePlanLabel,
  setupPlanLabel,
  setupSteps,
  type ClassStep,
  type SetupStep,
} from "./contract-setup-model";
import { agreementTotal } from "./contract-setup-totals";
import { LateTerms, MissingTermsNotice, PunctualityInReais } from "./contract-late-terms";
import styles from "./contract-setup.module.css";

const CENTS_PER_REAL = 100;

export function SetupParties(
  props: FormProps & {
    studentKnown: boolean;
    billingFirstDueDate?: { value: string; onChange: (value: string) => void } | undefined;
    dueError?: string;
  },
): ReactElement {
  return (
    <div className={styles.fields}>
      {!props.studentKnown && (
        <FormSection title={copyPt.student}>
          <ContractStudentField {...props} />
        </FormSection>
      )}
      <FormSection title={copyPt.financialOfficer}>
        <ContractPayerFields {...props} showCopyHint keepCopyVisible expanded />
      </FormSection>
      <FormSection title={copyPt.contractPeriod}>
        <div className={styles.dates}>
          <TermFields {...props} />
          {props.billingFirstDueDate ? (
            <RenewalFirstDueDate
              value={props.billingFirstDueDate.value}
              onChange={props.billingFirstDueDate.onChange}
              error={props.dueError}
            />
          ) : (
            <TextField
              name="billingFirstDueDate"
              label={copyPt.firstDueDate}
              placeholder={copyPt.ddMmYyyyLabel}
              date
              value={props.fields.billingFirstDueDate ?? props.fields.firstDueDate}
              error={props.errors.billingFirstDueDate}
              onChange={(value) => props.change("billingFirstDueDate", value)}
            />
          )}
        </div>
        <FirstDueNotice
          due={props.billingFirstDueDate?.value ?? props.fields.billingFirstDueDate}
          fields={props.fields}
        />
      </FormSection>
    </div>
  );
}

function RenewalFirstDueDate({
  value,
  onChange,
  error,
}: {
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
}): ReactElement {
  return (
    <Field name="renewal-first-due" className="max-w-48">
      <Label>{copyPt.firstDueDate}</Label>
      <Input
        size="sm"
        name="renewal-first-due"
        placeholder={copyPt.ddMmYyyyLabel}
        inputMode="numeric"
        value={value}
        invalid={Boolean(error)}
        onChange={(event) => onChange(event.target.value)}
      />
      {error && <FieldError match>{error}</FieldError>}
    </Field>
  );
}

export function SetupTuition(
  props: FormProps & { allowEnrollmentFee?: boolean | undefined },
): ReactElement {
  // Only a form that carries the late terms offers them; elsewhere they follow the school.
  const late = writesLateTerms(props.fields);
  return (
    <div className={styles.fields}>
      <ContractScholarshipFields {...props}>
        <PriceFields {...props} />
        {late ? <PunctualityInReais {...props} /> : <PunctualityField {...props} />}
        <TuitionPaymentPlan {...props} />
        {props.allowEnrollmentFee !== false && <EnrollmentFeeField {...props} />}
      </ContractScholarshipFields>
      {late && <LateTerms {...props} />}
      <MissingTermsNotice {...props} />
      <TuitionPreview {...props} />
      <SchoolConditions {...props} />
    </div>
  );
}

function TuitionPaymentPlan({ fields, errors, change }: FormProps): ReactElement {
  const fullScholarship = fields.scholarshipMode === "FULL";
  const duration = durationFromDates(fields);
  const defaultCount = Number.isInteger(duration) && duration > 0 ? String(duration) : "";
  const count = fields.paymentPlan === "special" ? fields.installmentCount : defaultCount;
  return (
    <div className={styles.installmentField}>
      <Field name="installmentCount">
        <Label>{copyPt.monthlyInstallments}</Label>
        <Input
          size="sm"
          name="installmentCount"
          autoComplete="off"
          placeholder={copyPt.example12}
          inputMode="numeric"
          disabled={fullScholarship}
          value={fullScholarship ? "0" : count}
          invalid={!fullScholarship && Boolean(errors.installmentCount)}
          onChange={(event) => {
            const next = boundedInstallmentInput(event.target.value);
            change("installmentCount", next);
            change("paymentPlan", next === defaultCount ? "common" : "special");
          }}
        />
        {!fullScholarship && errors.installmentCount && (
          <FieldError match>{errors.installmentCount}</FieldError>
        )}
      </Field>
    </div>
  );
}

function TuitionPreview({ preview, fields, offer }: FormProps): ReactElement {
  const fullScholarship = fields.scholarshipMode === "FULL";
  const onTime = onTimePlanLabel({ preview, fields, offer });
  return (
    <dl
      className={styles.tuitionTotal}
      aria-label={copyPt.summaryOfMonthlyPayments}
      aria-live="polite"
    >
      <div>
        <dt>{copyPt.payment}</dt>
        <dd>{fullScholarship ? copyPt.fullScholarship : setupPlanLabel(preview)}</dd>
        {fullScholarship && <p>{copyPt.noTuitionCharges}</p>}
        {onTime && (
          <p>
            {copyPt.untilDueDate} {onTime}
          </p>
        )}
      </div>
      <div>
        <dt>{copyPt.totalMonthlyPayments}</dt>
        <dd>{preview ? money(preview.principalAmountCents) : copyPt.tbd}</dd>
      </div>
      <div>
        <dt>{copyPt.effectivePeriod}</dt>
        <dd>
          {fields.firstDueDate && fields.endsOn
            ? `${fields.firstDueDate} → ${fields.endsOn}`
            : copyPt.datesToBeDefined}
        </dd>
        {preview && preview.installments.length > 0 && (
          <p>
            {copyPt.firstDueDateIn} {formatDateOnlyBR(preview.installments[0]?.dueDate)}
          </p>
        )}
      </div>
    </dl>
  );
}

function SchoolConditions({ offer, fields }: FormProps): ReactElement | null {
  if (!offer) return null;
  return (
    <details className={`${styles.disclosure} ${styles.schoolConditions}`}>
      <summary>{copyPt.schoolConditions}</summary>
      <dl className={`${styles.reviewList} ${styles.schoolConditionsList}`}>
        <div>
          <ConditionLabel
            label={copyPt.referenceMonth}
            help="Valor definido em Ajustes para orientar a negociação. O valor acordado pode ser maior ou menor, respeitando o piso calculado pelo desconto máximo."
          />
          <dd>{money(offer.tuitionCeilingCents)}</dd>
        </div>
        <div>
          <ConditionLabel
            label={copyPt.maximumDiscount}
            help="Define o piso da mensalidade acordada em relação ao valor de referência. Não há limite máximo para o valor negociado."
          />
          <dd>{offer.maximumDiscountPct.toLocaleString("pt-BR")}%</dd>
        </div>
        <div>
          <ConditionLabel
            label={copyPt.standardPunctuation}
            help="Desconto para pagamento até o vencimento. Quando há bolsa de mensalidade, este desconto fica em zero."
          />
          <dd>
            {fields.scholarshipMode === "NONE" ? termPercent(offer.punctualityDiscountPct) : "0%"}
          </dd>
        </div>
        {fields.interestRatePct === undefined && (
          <div>
            <ConditionLabel
              label={copyPt.interestCharges}
              help="Taxa mensal cobrada por atraso, proporcional aos dias vencidos e calculada com mês de 30 dias."
            />
            <dd>
              {(offer.interestRatePctMonthly ?? 0).toLocaleString("pt-BR")}
              {copyPt.percentPerMonthProratedByDay30DayMonth}
            </dd>
          </div>
        )}
        <div>
          <ConditionLabel
            label={copyPt.rescissoryFine}
            help="Percentual registrado no contrato para uma eventual rescisão."
          />
          <dd>{termPercent(offer.cancellationFeePct)}</dd>
        </div>
      </dl>
    </details>
  );
}

function ConditionLabel({ label, help }: { label: string; help: string }): ReactElement {
  return (
    <dt className={styles.conditionLabel}>
      <span>{label}</span>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-6"
              aria-label={formatMessage(copyPt.formatAbout, label)}
            />
          }
        >
          <Info aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent side="top" align="start">
          {help}
        </TooltipContent>
      </Tooltip>
    </dt>
  );
}

export function SetupReview({
  fields,
  preview,
  material,
  onEdit,
  billingFirstDueDate,
  notice,
  steps = setupSteps,
  classStep,
}: FormProps & {
  steps?: readonly SetupStep[] | undefined;
  classStep?: ClassStep | undefined;
  material: SetupMaterial;
  onEdit: (step: SetupStep) => void;
  notice?: ReactNode;
  billingFirstDueDate?: string | undefined;
}): ReactElement {
  const contract = steps.includes("tuition");
  const { total } = agreementTotal({ fields, preview, material, contract });
  const charged = steps.includes("material") && (contract || total > 0);
  return (
    <div className={styles.fields}>
      {classStep && <ReviewClass classStep={classStep} onEdit={onEdit} />}
      {contract && (
        <>
          <ReviewParties
            fields={fields}
            preview={preview}
            billingFirstDueDate={billingFirstDueDate}
            onEdit={onEdit}
          />
          <FirstDueNotice due={billingFirstDueDate ?? fields.billingFirstDueDate} fields={fields} />
          <ReviewTuition fields={fields} preview={preview} onEdit={onEdit} />
          <MissingTermsNotice fields={fields} />
        </>
      )}
      {steps.includes("material") && (
        <ReviewMaterial
          fields={fields}
          material={material}
          onEdit={onEdit}
          billingFirstDueDate={billingFirstDueDate}
        />
      )}
      {charged && <ReviewCharges total={classStep ? total : null} contract={contract} />}
      {notice}
    </div>
  );
}

function ReviewClass({
  classStep,
  onEdit,
}: {
  classStep: ClassStep;
  onEdit: (step: SetupStep) => void;
}): ReactElement {
  return (
    <FormSection
      title={copyPt.renewalNextRoom}
      action={
        <Button type="button" variant="text" size="inline" onClick={() => onEdit("class")}>
          {copyPt.edit}
        </Button>
      }
    >
      {classStep.review}
    </FormSection>
  );
}

function ReviewCharges({
  total,
  contract,
}: {
  /** Null where the totals already stay beside the steps. */
  total: number | null;
  contract: boolean;
}): ReactElement {
  return (
    <>
      {total !== null && (
        <p className={styles.reviewTotal}>
          <span>{contract ? copyPt.contractGrandTotal : copyPt.continuityTotal}</span>
          <strong>{money(total)}</strong>
        </p>
      )}
      <p className={styles.help}>{copyPt.onceYouFinishTheChargesWillAppearInThe}</p>
    </>
  );
}

function ReviewParties({
  fields,
  preview,
  billingFirstDueDate,
  onEdit,
}: {
  fields: FormProps["fields"];
  preview: FormProps["preview"];
  billingFirstDueDate?: string | undefined;
  onEdit: (step: SetupStep) => void;
}): ReactElement {
  const student = fields.studentMode === "create" ? fields.studentDraftName : fields.studentName;
  const payer = fields.payerMode === "create" ? fields.payerName : fields.payerLabel;
  const sameName = Boolean(student.trim()) && student.trim() === payer.trim();
  return (
    <FormSection
      title={copyPt.guardianAndTerm}
      action={
        <Button type="button" variant="text" size="inline" onClick={() => onEdit("parties")}>
          {copyPt.edit}
        </Button>
      }
    >
      <dl className={styles.reviewList}>
        <div>
          <dt>{sameName ? copyPt.studentAndFinancialOfficer : copyPt.student}</dt>
          <dd>{student}</dd>
        </div>
        {!sameName && (
          <div>
            <dt>{copyPt.financialOfficer}</dt>
            <dd>{payer}</dd>
          </div>
        )}
        <div>
          <dt>{copyPt.effectivePeriod}</dt>
          <dd>{contractPeriodLabel(fields)}</dd>
        </div>
        <div>
          <dt>{copyPt.firstDueDate}</dt>
          <dd>
            {preview?.installments[0]
              ? formatDateOnlyBR(preview.installments[0].dueDate)
              : (billingFirstDueDate ?? fields.billingFirstDueDate ?? fields.firstDueDate)}
          </dd>
        </div>
      </dl>
    </FormSection>
  );
}

function ReviewTuition({
  fields,
  preview,
  onEdit,
}: Pick<FormProps, "fields" | "preview"> & { onEdit: (step: SetupStep) => void }): ReactElement {
  const enrollmentFee = Math.round(Number(fields.enrollmentFee.replace(",", ".")) * CENTS_PER_REAL);
  return (
    <FormSection
      title={copyPt.tuitionPayments}
      action={
        <Button type="button" variant="text" size="inline" onClick={() => onEdit("tuition")}>
          {copyPt.edit}
        </Button>
      }
    >
      <div className={styles.reviewAmount}>
        <strong>{setupPlanLabel(preview)}</strong>
        {preview && (
          <span>
            {copyPt.total} {money(preview.principalAmountCents)}
          </span>
        )}
      </div>
      {fields.scholarshipMode !== "NONE" && (
        <p className={styles.help}>
          {copyPt.scholarshipOf} {fields.scholarshipMode === "FULL" ? "100" : fields.scholarshipPct}
          % · {fields.scholarshipAgreement}
        </p>
      )}
      <p className={styles.help}>
        {enrollmentFee > 0
          ? formatMessage(copyPt.formatEnrollmentFeeDue, money(enrollmentFee), fields.agreedOn)
          : copyPt.noEnrollmentFee}
      </p>
      <ReviewSchedule preview={preview} />
    </FormSection>
  );
}

function ReviewSchedule({ preview }: Pick<FormProps, "preview">): ReactElement | null {
  if (!preview || preview.installments.length === 0) return null;
  return (
    <details className={styles.disclosure}>
      <summary>{copyPt.seeDueDates}</summary>
      <table className={styles.calendar}>
        <caption className="sr-only">{copyPt.collectionsOfMonthlyPayments}</caption>
        <thead>
          <tr>
            <th scope="col">{copyPt.installment}</th>
            <th scope="col">{copyPt.dueDate}</th>
            <th scope="col">{copyPt.amount}</th>
          </tr>
        </thead>
        <tbody>
          {preview.installments.map((row) => (
            <tr key={row.sequenceNumber}>
              <td>{row.sequenceNumber}</td>
              <td>{formatDateOnlyBR(row.dueDate)}</td>
              <td>{money(row.amountCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

function ReviewMaterial({
  fields,
  material,
  onEdit,
  billingFirstDueDate,
}: {
  fields: FormProps["fields"];
  material: SetupMaterial;
  onEdit: (step: SetupStep) => void;
  billingFirstDueDate?: string | undefined;
}): ReactElement {
  const stageIds = fields.materialStageIds.split(",");
  const books = stageIds
    .map((id) => material.stages.data?.find((stage) => stage.id === id)?.internalCode)
    .filter((code): code is string => Boolean(code));
  return (
    <FormSection
      title={copyPt.materials}
      action={
        <Button type="button" variant="text" size="inline" onClick={() => onEdit("material")}>
          {copyPt.edit}
        </Button>
      }
    >
      {fields.materialBooks ? (
        <ContractBooksReview
          value={fields.materialBooks}
          material={material}
          firstDueDate={
            parseDateBR(billingFirstDueDate ?? fields.billingFirstDueDate ?? fields.firstDueDate) ??
            ""
          }
        />
      ) : (
        <MaterialQuoteReview
          fields={fields}
          material={material}
          bookCodes={books}
          billingFirstDueDate={billingFirstDueDate}
        />
      )}
    </FormSection>
  );
}

export function ContractBooksReview({
  value,
  firstDueDate,
  material,
}: {
  value: string;
  firstDueDate: string;
  material: SetupMaterial;
}): ReactElement {
  const books = contractBooks(value);
  if (books.length === 0) return <p className={styles.help}>{copyPt.noBooksInThisContract}</p>;
  return (
    <div className="grid gap-2">
      <p className="font-medium">
        {books.length === 1 ? "1 livro" : formatMessage(copyPt.formatBooks, books.length)}
      </p>
      <ul className="grid gap-1 text-caption text-muted-foreground">
        {books.map((book, index) => (
          <li key={index}>
            <span className="text-foreground">
              {material.stages.data?.find((stage) => stage.id === book.stageId)?.internalCode ??
                copyPt.bookToSet}
            </span>
            {" · "}
            {book.acquisition && material.prices.data ? (
              <BookScheduleSummary
                terms={book.acquisition}
                prices={material.prices.data}
                firstDueDate={firstDueDate}
              />
            ) : (
              <span>{copyPt.chargeToReview}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function MaterialQuoteReview({
  fields,
  material,
  bookCodes,
  billingFirstDueDate,
}: {
  fields: FormProps["fields"];
  material: SetupMaterial;
  bookCodes: string[];
  billingFirstDueDate: string | undefined;
}): ReactElement {
  if (fields.materialPayment === "NONE")
    return <p className={styles.help}>{copyPt.noNewAcquisition2}</p>;
  return (
    <>
      <p className={styles.bookNames}>{bookCodes.join(" · ") || copyPt.booksToSet}</p>
      <MaterialQuoteSummary fields={fields} material={material} />
      {fields.materialScholarshipMode !== "NONE" && (
        <p className={styles.help}>
          {copyPt.scholarshipOf}{" "}
          {fields.materialScholarshipMode === "FULL" ? "100" : fields.materialScholarshipPct}% ·{" "}
          {fields.materialScholarshipAgreement}
        </p>
      )}
      {material.effective && material.effective.receivableCents > 0 && (
        <p className={styles.help}>
          {copyPt.valueOfTheMaterialToBeReceivedLabel} {money(material.effective.receivableCents)}
          {copyPt.suffixWithADueDateOf}{" "}
          {billingFirstDueDate ?? fields.billingFirstDueDate ?? fields.firstDueDate}.
        </p>
      )}
    </>
  );
}
