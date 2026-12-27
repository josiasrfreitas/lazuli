"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { contractPeriodLabel } from "./contract-form-model";
import { contractBooks } from "./semester-books";
import { type ReactElement } from "react";
import { ChevronRight } from "lucide-react";
import { trpc } from "~/lib/trpc";
import { methodMix, type PaymentMethodOption } from "./book-schedule-model";
import { formatBRLFromCents as money } from "~/lib/format";
import type { FormProps } from "./contract-form-fields";
import type { SetupMaterial } from "./contract-setup-material";
import { setupPlanLabel, type ClassStep, type SetupStep } from "./contract-setup-model";
import { SetupTotals } from "./contract-setup-totals";
import styles from "./contract-setup.module.css";
const CENTS_PER_REAL = 100;

type SummaryRow = {
  step: SetupStep;
  title: string;
  value: string;
  detail?: string | undefined;
};

function materialValue(fields: FormProps["fields"]): string {
  if (fields.materialBooks) {
    const count = contractBooks(fields.materialBooks).length;
    if (count === 0) return copyPt.noBooks;
    return count === 1 ? "1 livro" : formatMessage(copyPt.formatBooks, count);
  }
  return fields.materialPayment === "NONE" ? copyPt.noNewAcquisition : copyPt.chooseInMaterialStep;
}

function materialDetail(
  fields: FormProps["fields"],
  methods: PaymentMethodOption[] | undefined,
): string | undefined {
  const books = contractBooks(fields.materialBooks);
  if (books.some((book) => book.stageId && !book.acquisition)) return copyPt.chargeToReview;
  const schedules = books.flatMap((book) => book.acquisition?.schedule ?? []);
  return schedules.length > 0 ? methodMix(schedules, methods) : undefined;
}

function summaryRows({
  fields,
  preview,
  methods,
}: {
  fields: FormProps["fields"];
  preview: FormProps["preview"];
  methods: PaymentMethodOption[] | undefined;
}): SummaryRow[] {
  const payer = fields.payerMode === "create" ? fields.payerName : fields.payerLabel;
  const fee = Math.round(Number(fields.enrollmentFee.replace(",", ".")) * CENTS_PER_REAL);
  return [
    {
      step: "parties",
      title: copyPt.guardianAndTerm,
      value: payer || copyPt.responsibleToDefine,
      detail: contractPeriodLabel(fields),
    },
    {
      step: "tuition",
      title: copyPt.tuitionPayments,
      value: setupPlanLabel(preview),
      detail: fee > 0 ? formatMessage(copyPt.formatEnrollment, money(fee)) : copyPt.noEnrollmentFee,
    },
    {
      step: "material",
      title: copyPt.materials,
      value: materialValue(fields),
      detail: materialDetail(fields, methods),
    },
    { step: "review", title: copyPt.review, value: "Revisar o combinado" },
  ];
}

/** Only what this conversation settles, in the order it is asked. */
function orderedRows({
  classStep,
  contract,
  steps,
}: {
  classStep: ClassStep;
  contract: SummaryRow[];
  steps: readonly SetupStep[];
}): SummaryRow[] {
  const rows: SummaryRow[] = [
    { step: "class", title: copyPt.renewalNextRoom, ...classStep },
    ...contract,
  ];
  return steps.flatMap((step) => rows.filter((row) => row.step === step));
}

export function SetupSummary({
  fields,
  preview,
  material,
  step,
  onEdit,
  pending,
  totals = false,
  offer,
  steps,
  classStep,
}: Pick<FormProps, "fields" | "preview"> & {
  offer?: FormProps["offer"];
  material: SetupMaterial;
  step: SetupStep;
  onEdit: (step: SetupStep) => void;
  pending: boolean;
  steps: readonly SetupStep[];
  classStep?: ClassStep | undefined;
  /** Adds the course, material and grand totals below the steps. */
  totals?: boolean;
}): ReactElement {
  const methods = trpc.finance.paymentMethods.useQuery().data;
  const contract = summaryRows({ fields, preview, methods });
  const rows = classStep ? orderedRows({ classStep, contract, steps }) : contract;
  return (
    <>
      <nav aria-label={copyPt.contractMatters}>
        <ol className={styles.summaryList}>
          {rows.map((row) => (
            <li key={row.step}>
              <button
                type="button"
                disabled={pending}
                aria-current={step === row.step ? "step" : undefined}
                onClick={() => onEdit(row.step)}
                className={styles.summaryItem}
              >
                <span className={styles.summaryLabel}>
                  {row.title}
                  <ChevronRight aria-hidden="true" />
                </span>
                <span className={styles.summaryValue}>{row.value}</span>
                {row.detail && <span className={styles.summaryDetail}>{row.detail}</span>}
              </button>
            </li>
          ))}
        </ol>
      </nav>
      {totals && (
        <SetupTotals
          fields={fields}
          preview={preview}
          offer={offer}
          material={material}
          compact={Boolean(classStep)}
          contract={steps.includes("tuition") || !classStep}
        />
      )}
    </>
  );
}
