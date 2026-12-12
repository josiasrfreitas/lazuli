"use client";

import type { ReactElement } from "react";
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
} from "./contract-form-model";
import { TextField } from "./contract-text-field";
import { ContractScholarshipFields } from "./contract-scholarship-fields";
import { ContractPayerFields } from "./contract-payer-fields";
import { MaterialQuoteSummary, type SetupMaterial } from "./contract-setup-material";
import { onTimePlanLabel, setupPlanLabel, type SetupStep } from "./contract-setup-model";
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
        <FormSection title="Aluno">
          <ContractStudentField {...props} />
        </FormSection>
      )}
      <FormSection title="Responsável financeiro">
        <ContractPayerFields {...props} showCopyHint keepCopyVisible expanded />
      </FormSection>
      <FormSection title="Período do contrato">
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
              label="Primeiro vencimento"
              placeholder="dd/mm/aaaa"
              date
              maskedDate
              value={props.fields.billingFirstDueDate ?? props.fields.firstDueDate}
              error={props.errors.billingFirstDueDate}
              onChange={(value) => props.change("billingFirstDueDate", value)}
            />
          )}
        </div>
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
      <Label>Primeiro vencimento</Label>
      <Input
        size="sm"
        name="renewal-first-due"
        placeholder="dd/mm/aaaa"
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
  return (
    <div className={styles.fields}>
      <ContractScholarshipFields {...props}>
        <PriceFields {...props} />
        <PunctualityField {...props} />
        <TuitionPaymentPlan {...props} />
        {props.allowEnrollmentFee !== false && <EnrollmentFeeField {...props} />}
      </ContractScholarshipFields>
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
        <Label>Parcelas mensais</Label>
        <Input
          size="sm"
          name="installmentCount"
          autoComplete="off"
          placeholder="Ex.: 12"
          inputMode="numeric"
          disabled={fullScholarship}
          value={fullScholarship ? "0" : count}
          invalid={!fullScholarship && Boolean(errors.installmentCount)}
          onChange={(event) => {
            const next = boundedInstallmentInput(event.target.value, duration);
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
    <dl className={styles.tuitionTotal} aria-label="Resumo das mensalidades" aria-live="polite">
      <div>
        <dt>Pagamento</dt>
        <dd>{fullScholarship ? "Bolsa integral" : setupPlanLabel(preview)}</dd>
        {fullScholarship && <p>Sem cobrança de mensalidades.</p>}
        {onTime && <p>Até o vencimento: {onTime}</p>}
      </div>
      <div>
        <dt>Total de mensalidades</dt>
        <dd>{preview ? money(preview.principalAmountCents) : "A definir"}</dd>
      </div>
      <div>
        <dt>Vigência</dt>
        <dd>
          {fields.firstDueDate && fields.endsOn
            ? `${fields.firstDueDate} → ${fields.endsOn}`
            : "Datas a definir"}
        </dd>
        {preview && preview.installments.length > 0 && (
          <p>Primeiro vencimento em {formatDateOnlyBR(preview.installments[0]?.dueDate)}</p>
        )}
      </div>
    </dl>
  );
}

function SchoolConditions({ offer, fields }: FormProps): ReactElement | null {
  if (!offer) return null;
  return (
    <details className={`${styles.disclosure} ${styles.schoolConditions}`}>
      <summary>Condições da escola</summary>
      <dl className={`${styles.reviewList} ${styles.schoolConditionsList}`}>
        <div>
          <ConditionLabel
            label="Mensalidade de referência"
            help="Valor definido em Ajustes para orientar a negociação. O valor acordado pode ser maior ou menor, respeitando o piso calculado pelo desconto máximo."
          />
          <dd>{money(offer.tuitionCeilingCents)}</dd>
        </div>
        <div>
          <ConditionLabel
            label="Desconto máximo"
            help="Define o piso da mensalidade acordada em relação ao valor de referência. Não há limite máximo para o valor negociado."
          />
          <dd>{offer.maximumDiscountPct.toLocaleString("pt-BR")}%</dd>
        </div>
        <div>
          <ConditionLabel
            label="Pontualidade padrão"
            help="Desconto para pagamento até o vencimento. Quando há bolsa de mensalidade, este desconto fica em zero."
          />
          <dd>
            {(fields.scholarshipMode === "NONE" ? offer.punctualityDiscountPct : 0).toLocaleString(
              "pt-BR",
            )}
            %
          </dd>
        </div>
        <div>
          <ConditionLabel
            label="Juros"
            help="Taxa mensal cobrada por atraso, proporcional aos dias vencidos e calculada com mês de 30 dias."
          />
          <dd>
            {offer.interestRatePctMonthly.toLocaleString("pt-BR")}% ao mês · proporcional aos dias
            (base de 30 dias)
          </dd>
        </div>
        <div>
          <ConditionLabel
            label="Multa rescisória"
            help="Percentual registrado no contrato para uma eventual rescisão."
          />
          <dd>{offer.cancellationFeePct.toLocaleString("pt-BR")}%</dd>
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
              aria-label={`Sobre ${label}`}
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
}: FormProps & {
  material: SetupMaterial;
  onEdit: (step: SetupStep) => void;
  billingFirstDueDate?: string | undefined;
}): ReactElement {
  return (
    <div className={styles.fields}>
      <ReviewParties
        fields={fields}
        preview={preview}
        billingFirstDueDate={billingFirstDueDate}
        onEdit={onEdit}
      />
      <ReviewTuition fields={fields} preview={preview} onEdit={onEdit} />
      <ReviewMaterial
        fields={fields}
        material={material}
        onEdit={onEdit}
        billingFirstDueDate={billingFirstDueDate}
      />
      <p className={styles.help}>
        Ao concluir, as cobranças ficarão disponíveis no financeiro do aluno.
      </p>
    </div>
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
      title="Responsável e período"
      action={
        <Button type="button" variant="text" size="inline" onClick={() => onEdit("parties")}>
          Editar
        </Button>
      }
    >
      <dl className={styles.reviewList}>
        <div>
          <dt>{sameName ? "Aluno e responsável financeiro" : "Aluno"}</dt>
          <dd>{student}</dd>
        </div>
        {!sameName && (
          <div>
            <dt>Responsável financeiro</dt>
            <dd>{payer}</dd>
          </div>
        )}
        <div>
          <dt>Vigência</dt>
          <dd>{contractPeriodLabel(fields)}</dd>
        </div>
        <div>
          <dt>Primeiro vencimento</dt>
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
      title="Mensalidades"
      action={
        <Button type="button" variant="text" size="inline" onClick={() => onEdit("tuition")}>
          Editar
        </Button>
      }
    >
      <div className={styles.reviewAmount}>
        <strong>{setupPlanLabel(preview)}</strong>
        {preview && <span>Total {money(preview.principalAmountCents)}</span>}
      </div>
      {fields.scholarshipMode !== "NONE" && (
        <p className={styles.help}>
          Bolsa de {fields.scholarshipMode === "FULL" ? "100" : fields.scholarshipPct}% ·{" "}
          {fields.scholarshipAgreement}
        </p>
      )}
      <p className={styles.help}>
        {enrollmentFee > 0
          ? `Taxa de matrícula ${money(enrollmentFee)} · vence em ${fields.agreedOn}`
          : "Sem taxa de matrícula"}
      </p>
      <ReviewSchedule preview={preview} />
    </FormSection>
  );
}

function ReviewSchedule({ preview }: Pick<FormProps, "preview">): ReactElement | null {
  if (!preview || preview.installments.length === 0) return null;
  return (
    <details className={styles.disclosure}>
      <summary>Ver vencimentos</summary>
      <table className={styles.calendar}>
        <caption className="sr-only">Cobranças das mensalidades</caption>
        <thead>
          <tr>
            <th scope="col">Parcela</th>
            <th scope="col">Vencimento</th>
            <th scope="col">Valor</th>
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
      title="Material"
      action={
        <Button type="button" variant="text" size="inline" onClick={() => onEdit("material")}>
          Editar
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
  if (books.length === 0) return <p className={styles.help}>Nenhum livro neste contrato.</p>;
  const charged = books.filter((book) => book.acquisition).length;
  const headline = [
    books.length === 1 ? "1 livro" : `${books.length} livros`,
    chargedLabel(charged, books.length),
  ].join(" · ");
  return (
    <div className="grid gap-2">
      <p className="font-medium">{headline}</p>
      <ul className="grid gap-1 text-caption text-muted-foreground">
        {books.map((book, index) => (
          <li key={index}>
            <span className="text-foreground">
              {material.stages.data?.find((stage) => stage.id === book.stageId)?.internalCode ??
                "Livro a definir"}
            </span>
            {" · "}
            {book.acquisition && material.prices.data ? (
              <BookScheduleSummary
                terms={book.acquisition}
                prices={material.prices.data}
                firstDueDate={firstDueDate}
              />
            ) : (
              <span>
                {bookPaymentLabel(book)}
                {book.agreedPriceCents ? ` · ${money(book.agreedPriceCents)}` : ""}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function bookPaymentLabel(book: ReturnType<typeof contractBooks>[number]): string {
  return book.acquisitionSemester
    ? `Reservado para o ${book.acquisitionSemester}º semestre`
    : "Reservado, data em aberto";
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
  if (fields.materialPayment === "NONE") return <p className={styles.help}>Sem nova aquisição.</p>;
  return (
    <>
      <p className={styles.bookNames}>{bookCodes.join(" · ") || "Livros a definir"}</p>
      <MaterialQuoteSummary fields={fields} material={material} />
      {fields.materialScholarshipMode !== "NONE" && (
        <p className={styles.help}>
          Bolsa de{" "}
          {fields.materialScholarshipMode === "FULL" ? "100" : fields.materialScholarshipPct}% ·{" "}
          {fields.materialScholarshipAgreement}
        </p>
      )}
      {material.effective && material.effective.receivableCents > 0 && (
        <p className={styles.help}>
          Valor do material a receber: {money(material.effective.receivableCents)}, com vencimento
          em {billingFirstDueDate ?? fields.billingFirstDueDate ?? fields.firstDueDate}.
        </p>
      )}
    </>
  );
}

function chargedLabel(charged: number, total: number): string {
  if (charged === 0) return "só reservados";
  if (charged < total) return `${charged} com cobrança`;
  return total === 1 ? "com cobrança" : "todos com cobrança";
}
