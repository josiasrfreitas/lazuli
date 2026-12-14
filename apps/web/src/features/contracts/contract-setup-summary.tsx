"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { contractPeriodLabel } from "./contract-form-model";
import { contractBooks } from "./semester-books";
import { bookQuote } from "./book-agreement";
import { type ReactElement } from "react";
import { ChevronRight } from "lucide-react";
import { trpc } from "~/lib/trpc";
import { methodMix, type PaymentMethodOption } from "./book-schedule-model";
import { formatBRLFromCents as money } from "~/lib/format";
import type { FormProps } from "./contract-form-fields";
import type { SetupMaterial } from "./contract-setup-material";
import { setupPlanLabel, type SetupStep } from "./contract-setup-model";
import styles from "./contract-setup.module.css";
const CENTS_PER_REAL = 100;

type SummaryRow = {
  step: SetupStep;
  title: string;
  value: string;
  detail?: string | undefined;
};

function materialValue(
  fields: FormProps["fields"],
  material: SetupMaterial,
  planOnly: boolean,
): string {
  if (fields.materialBooks) {
    const books = contractBooks(fields.materialBooks);
    if (books.length === 0) return copyPt.noBooks;
    const label = books.length === 1 ? "1 livro" : formatMessage(copyPt.formatBooks, books.length);
    const prices = material.prices.data;
    if (!planOnly || !prices) return label;
    // Plan-only receivables are nominal: the summary can show what the books add up to.
    const total = books.reduce(
      (sum, book) => sum + (book.acquisition ? bookQuote(book.acquisition, prices).net : 0),
      0,
    );
    return total > 0 ? `${label} · ${money(total)}` : label;
  }
  if (planOnly) return copyPt.chooseInMaterialStep;
  if (fields.materialPayment === "NONE") return copyPt.noNewAcquisition;
  if (!material.effective) return copyPt.booksAndValuesToDefine;
  const books = material.count === 1 ? "livro" : "livros";
  return `${material.count} ${books} · ${money(material.effective.chargedCents)}`;
}

function materialDetail(
  fields: FormProps["fields"],
  methods: PaymentMethodOption[] | undefined,
  planOnly: boolean,
): string | undefined {
  if (fields.materialBooks) {
    const schedules = contractBooks(fields.materialBooks).flatMap(
      (book) => book.acquisition?.schedule ?? [],
    );
    return schedules.length > 0 ? methodMix(schedules, methods) : undefined;
  }
  if (planOnly) return undefined;
  if (fields.materialPayment === "NONE") return undefined;
  if (fields.materialScholarshipMode === "FULL") return copyPt.fullScholarship;
  if (fields.materialPayment === "CASH") return copyPt.upfrontTransfer;
  return formatMessage(copyPt.formatInstallmentsCardPayout, fields.materialInstallments || "—");
}

function summaryRows({
  fields,
  preview,
  material,
  methods,
  planOnly,
}: {
  fields: FormProps["fields"];
  preview: FormProps["preview"];
  material: SetupMaterial;
  methods: PaymentMethodOption[] | undefined;
  planOnly: boolean;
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
      value: materialValue(fields, material, planOnly),
      detail: materialDetail(fields, methods, planOnly),
    },
    { step: "review", title: copyPt.review, value: "Revisar o combinado" },
  ];
}

export function SetupSummary({
  fields,
  preview,
  material,
  step,
  onEdit,
  pending,
  planOnly = false,
}: Pick<FormProps, "fields" | "preview"> & {
  material: SetupMaterial;
  step: SetupStep;
  onEdit: (step: SetupStep) => void;
  pending: boolean;
  planOnly?: boolean;
}): ReactElement {
  const methods = trpc.finance.paymentMethods.useQuery().data;
  const rows = summaryRows({ fields, preview, material, methods, planOnly });
  return (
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
  );
}
