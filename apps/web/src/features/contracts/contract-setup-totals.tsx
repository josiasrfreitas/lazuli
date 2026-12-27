"use client";
import { priceAfterDiscountCents } from "@lazuli/domain";
import type { ReactElement } from "react";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { formatBRLFromCents as money } from "~/lib/format";
import { bookQuote } from "./book-agreement";
import type { FormProps } from "./contract-form-fields";
import { punctualityInput } from "./contract-form-model";
import type { SetupMaterial } from "./contract-setup-material";
import { contractBooks } from "./semester-books";
import styles from "./contract-setup.module.css";

type Books = { count: number; cents: number; scholarship: boolean };

/** Nominal total of the planned books, or undefined before the Material step sets them. */
export function plannedBooks(
  fields: FormProps["fields"],
  material: SetupMaterial,
): Books | undefined {
  if (!fields.materialBooks) return undefined;
  // A row still being filled in has no book yet: it neither counts nor costs.
  const books = contractBooks(fields.materialBooks).filter((book) => book.stageId);
  const prices = material.prices.data;
  let cents = 0;
  let scholarship = false;
  for (const book of books) {
    if (!book.acquisition) continue;
    if ((book.acquisition.scholarshipPct ?? 0) > 0) scholarship = true;
    if (prices) cents += bookQuote(book.acquisition, prices).net;
  }
  return { count: books.length, cents, scholarship };
}

function booksLabel(count: number): string {
  if (count === 0) return copyPt.noBooks;
  return count === 1 ? "1 livro" : formatMessage(copyPt.formatBooks, count);
}

function tuitionLabel(count: number): string {
  return count === 1 ? copyPt.oneTuitionPayment : formatMessage(copyPt.formatTuitionCount, count);
}

/** Remounts on every new value, so a changed amount settles in instead of snapping. */
function LiveValue({
  value,
  className,
}: {
  value: string;
  className?: string | undefined;
}): ReactElement {
  return (
    <span key={value} className={`${styles.liveValue} ${className ?? ""}`}>
      {value}
    </span>
  );
}

type TotalsProps = Pick<FormProps, "fields" | "preview" | "offer"> & {
  material: SetupMaterial;
  /** Only the grand total, where the rows above already say what is in it. */
  compact?: boolean;
  /** False when only books are charged, on a contract that stays as it is. */
  contract?: boolean;
};

const CENTS_PER_REAL = 100;

/** Everything this agreement will charge. */
export function agreementTotal({
  fields,
  preview,
  material,
  contract = true,
}: Omit<TotalsProps, "offer">): { fee: number; total: number } {
  const books = plannedBooks(fields, material)?.cents ?? 0;
  if (!contract) return { fee: 0, total: books };
  const fee = Math.round(Number(fields.enrollmentFee.replace(",", ".")) * CENTS_PER_REAL) || 0;
  const course = (preview?.installments ?? []).reduce((sum, item) => sum + item.amountCents, 0);
  return { fee, total: course + fee + books };
}

function tuitionTotals({
  fields,
  preview,
  offer,
}: Pick<TotalsProps, "fields" | "preview" | "offer">): {
  course: number;
  onTimeCourse: number;
  punctual: boolean;
} {
  const installments = preview?.installments ?? [];
  const course = installments.reduce((sum, item) => sum + item.amountCents, 0);
  const rate =
    offer && fields.scholarshipMode === "NONE"
      ? (punctualityInput(fields).punctualityDiscountPct ?? offer.punctualityDiscountPct)
      : 0;
  const punctual = rate > 0 && Number.isFinite(rate) && installments.length > 0;
  const onTimeCourse = punctual
    ? installments.reduce((sum, item) => sum + priceAfterDiscountCents(item.amountCents, rate), 0)
    : course;
  return { course, onTimeCourse, punctual };
}

function describeCourse(
  { fields, preview }: Pick<TotalsProps, "fields" | "preview">,
  punctual: boolean,
): string {
  if (!preview) return copyPt.tbd;
  if (fields.scholarshipMode === "FULL") return copyPt.fullScholarship;
  const scholarshipPct = fields.scholarshipMode === "PARTIAL" ? fields.scholarshipPct.trim() : "";
  return [
    tuitionLabel(preview.installments.length),
    scholarshipPct ? formatMessage(copyPt.formatWithScholarshipPct, scholarshipPct) : null,
    punctual ? copyPt.fullPriceLower : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function describeBooks(books: Books | undefined): string {
  if (!books) return copyPt.chooseInMaterialStep;
  return [booksLabel(books.count), books.scholarship ? copyPt.withBookScholarship : null]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Course, material and grand total of the contract being planned. Amounts are what will be
 * charged: tuition already carries the scholarship, and the on-time discount stays out of the
 * total because it only applies to payments made by the due date.
 */
export function SetupTotals({
  fields,
  preview,
  offer,
  material,
  contract = true,
  compact = false,
}: TotalsProps): ReactElement | null {
  const { course, onTimeCourse, punctual } = tuitionTotals({ fields, preview, offer });
  const books = plannedBooks(fields, material);
  const { fee, total } = agreementTotal({ fields, preview, material, contract });
  // Books are optional on a contract that stays: with none there is nothing to add up.
  if (!contract && total === 0) return null;
  const courseDetail = describeCourse({ fields, preview }, punctual);
  const booksDetail = describeBooks(books);
  return (
    <section className={styles.totals} aria-label={copyPt.contractTotals} aria-live="polite">
      {!compact && (
        <dl className={styles.totalsList}>
          {contract && (
            <div>
              <dt>{copyPt.course}</dt>
              <dd>
                <LiveValue value={preview ? money(course) : "—"} />
              </dd>
              <dd className={styles.totalsDetail}>{courseDetail}</dd>
            </div>
          )}
          {fee > 0 && (
            <div>
              <dt>{copyPt.enrollmentFee}</dt>
              <dd>
                <LiveValue value={money(fee)} />
              </dd>
            </div>
          )}
          <div>
            <dt>{copyPt.materials}</dt>
            <dd>
              <LiveValue value={books ? money(books.cents) : "—"} />
            </dd>
            <dd className={styles.totalsDetail}>{booksDetail}</dd>
          </div>
        </dl>
      )}
      <div className={styles.totalsGrand} data-compact={compact || undefined}>
        <span>{contract ? copyPt.contractGrandTotal : copyPt.continuityTotal}</span>
        <LiveValue value={money(total)} className={styles.totalsGrandValue} />
      </div>
      {contract && punctual && (
        <p className={styles.totalsNote}>
          {formatMessage(
            copyPt.formatPayingOnTimeTotal,
            money(onTimeCourse),
            money(total - course + onTimeCourse),
          )}
        </p>
      )}
    </section>
  );
}
