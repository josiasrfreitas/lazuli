"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import {
  Button,
  CurrencyInput,
  Field,
  FieldError,
  InlineSkeleton,
  Label,
  SegmentedControl,
  SegmentedControlItem,
} from "@lazuli/ui";
import { Plus, Trash2 } from "lucide-react";
import { bookQuote } from "./book-agreement";
import { BookScholarship } from "./book-scholarship";
import { plannedScheduleLine, withoutAmounts } from "./book-schedule-model";
import styles from "./material-plan.module.css";
import { MaterialBookSelection } from "./material-book-fields";
import { materialBookOptions } from "./material-book-options";
import { initialBookTerms } from "./book-receipt-terms";
import { BookSchedule } from "./book-schedule";
import { SelectControl } from "~/features/classes/form-controls";
import { useEffect, useState, type ReactElement } from "react";
import type { ContractMaterialInput } from "@lazuli/validators";
import type { FormProps } from "./contract-form-fields";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { parseDateBR } from "~/lib/masks";
import { durationFromDates, MONTHS_PER_SEMESTER } from "./contract-form-model";
import type { SetupMaterial } from "./contract-setup-material";

type Book = {
  stageId: string | null;
  acquisitionSemester: number | null;
  agreedPriceCents?: number | null | undefined;
  acquisition?: ContractMaterialInput;
};
export function contractBooks(value: string | undefined): Book[] {
  return value ? (JSON.parse(value) as Book[]) : [];
}

export function SemesterBooks({
  fields,
  change,
  errors,
  requireReceivable: receivableRequired = false,
  planOnly = false,
  billingDueDate,
  contractId,
  material,
}: Pick<FormProps, "fields" | "change" | "errors"> & {
  material: SetupMaterial;
  requireReceivable?: boolean;
  /** Enrollment: every book gets a receivable that only plans the payment, at nominal value. */
  planOnly?: boolean;
  billingDueDate?: string | undefined;
  contractId?: string;
}): ReactElement {
  const catalog = material.stages.data ?? [];
  const requireReceivable = receivableRequired || planOnly;
  const rows = draftBooks({ fields, material, requireReceivable, planOnly, contractId });
  const serialized = JSON.stringify(rows);
  useEffect(() => {
    if (fields.materialBooks !== serialized) change("materialBooks", serialized);
  }, [serialized, change, fields.materialBooks]);
  const save = (next: Book[]): void => change("materialBooks", JSON.stringify(next));
  const defaultDueDate =
    parseDateBR(billingDueDate ?? fields.billingFirstDueDate ?? fields.firstDueDate) ?? "";
  return (
    <section className={styles.plan}>
      <MaterialStatus material={material} />
      {rows.length === 0 && (
        <p className={styles.empty}>{copyPt.noBooksInThisContractAddTheBooksThe}</p>
      )}
      {rows.map((book, index) => (
        <SemesterBookRow
          key={index}
          book={book}
          index={index}
          rows={rows}
          requireReceivable={requireReceivable}
          planOnly={planOnly}
          periods={durationFromDates(fields, MONTHS_PER_SEMESTER)}
          defaultDueDate={defaultDueDate}
          remove={() => save(rows.filter((_book, position) => position !== index))}
          catalog={catalog}
          material={material}
          update={(row) => save(rows.map((old, position) => (position === index ? row : old)))}
        />
      ))}
      <Button
        type="button"
        variant="secondary"
        className="justify-self-start"
        onClick={() => save([...rows, { stageId: null, acquisitionSemester: null }])}
      >
        <Plus aria-hidden="true" /> {copyPt.addBook}
      </Button>
      {errors.materialBooks && (
        <p role="alert" className={styles.issue}>
          {errors.materialBooks}
        </p>
      )}
    </section>
  );
}

/** Books of the draft; the first visit seeds them from the stage suggestions and the price table. */
function draftBooks({
  fields,
  material,
  requireReceivable,
  planOnly,
  contractId,
}: {
  fields: FormProps["fields"];
  material: SetupMaterial;
  requireReceivable: boolean;
  planOnly: boolean;
  contractId: string | undefined;
}): Book[] {
  const stored = contractBooks(fields.materialBooks);
  const suggestions = fields.materialStageIds.split(",");
  const length = fields.materialBooks ? stored.length : suggestions.filter(Boolean).length;
  return Array.from({ length }, (_entry, index) =>
    seededBook(
      stored[index] ?? {
        stageId: suggestions[index] || null,
        acquisitionSemester: index === 0 ? 1 : null,
      },
      { material, requireReceivable, planOnly, contractId },
    ),
  );
}

function seededBook(
  book: Book,
  {
    material,
    requireReceivable,
    planOnly,
    contractId,
  }: {
    material: SetupMaterial;
    requireReceivable: boolean;
    planOnly: boolean;
    contractId: string | undefined;
  },
): Book {
  const catalog = material.stages.data ?? [];
  const prices = material.prices.data;
  const stage = catalog.find((item) => item.id === book.stageId);
  if (!stage || !prices || book.acquisition || book.agreedPriceCents !== undefined) return book;
  if (requireReceivable) {
    const reserved = material.status.data?.plannedBooks.find(
      (item) => item.contractId === contractId && item.stageId === stage.id,
    );
    const agreed = { ...book, agreedPriceCents: reserved?.agreedPriceCents };
    return bookForPayment({ book: agreed, value: "now", catalog, prices, planOnly });
  }
  const reference = initialBookTerms(stage, prices).expectedTotalCents;
  return reference > 0 ? { ...book, agreedPriceCents: reference } : book;
}

function purchaseStatus(item: { acquired: boolean; awaitingPayment: boolean }): string {
  if (item.acquired) return copyPt.alreadyPurchased;
  return item.awaitingPayment ? copyPt.bookAwaitingPayment : copyPt.noPurchaseRecorded;
}

function MaterialStatus({ material }: { material: SetupMaterial }): ReactElement | null {
  const current = material.status.data?.current ?? [];
  const next = material.status.data?.nextAcquisitions ?? [];
  if (current.length === 0 && next.length === 0) return null;
  return (
    <ul className={styles.status}>
      {current.map((item) => (
        <li key={item.id}>
          {copyPt.inUseLabel} <strong>{item.code}</strong>
          {purchaseStatus(item)}
        </li>
      ))}
      {next.map((item) => (
        <li key={item.id}>
          {copyPt.nextToPurchase} <strong>{item.code}</strong>,{" "}
          {item.neededOn
            ? formatMessage(copyPt.formatUntil2, formatDateOnlyBR(item.neededOn))
            : copyPt.asTheStudentProgresses}
        </li>
      ))}
    </ul>
  );
}

type BookRowProps = {
  book: Book;
  index: number;
  rows: Book[];
  requireReceivable: boolean;
  planOnly: boolean;
  periods: number;
  defaultDueDate: string;
  remove: () => void;
  catalog: NonNullable<SetupMaterial["stages"]["data"]>;
  material: SetupMaterial;
  update: (book: Book) => void;
};

function BookTimingFields({
  planOnly,
  book,
  material,
  index,
  periods,
  update,
  catalog,
}: Pick<
  BookRowProps,
  "planOnly" | "book" | "material" | "index" | "periods" | "update" | "catalog"
>): ReactElement | null {
  if (!book.stageId || book.acquisition) return null;
  const prices = material.prices.data;
  if (planOnly)
    return material.prices.isLoading ? (
      <InlineSkeleton shape="block" className="h-9 w-full" />
    ) : (
      <p className={styles.quiet}>{copyPt.materialPriceMissingForReceivable}</p>
    );
  return (
    <BookTiming
      book={book}
      index={index}
      periods={periods}
      onChange={(value) => update(bookForPayment({ book, value, catalog, prices }))}
    />
  );
}

function SemesterBookRow({
  book,
  index,
  rows,
  requireReceivable,
  planOnly,
  periods,
  defaultDueDate,
  remove,
  catalog,
  material,
  update,
}: BookRowProps): ReactElement {
  const prices = material.prices.data;
  const stage = catalog.find((item) => item.id === book.stageId);
  const label = stage
    ? `${stage.name} · ${stage.internalCode}`
    : formatMessage(copyPt.formatBook, index + 1);
  return (
    <article className={styles.book} aria-label={label}>
      <div className={styles.bookHeader}>
        <SemesterBookSearch
          index={index}
          catalog={catalog}
          selected={rows.map((row) => row.stageId ?? "")}
          pending={material.stages.isLoading}
          failed={material.stages.isError}
          onChange={(stageId) =>
            update({
              stageId: stageId || null,
              acquisitionSemester: book.acquisitionSemester,
            })
          }
        />
        {book.stageId && <BookPrice book={book} index={index} prices={prices} update={update} />}
        {!requireReceivable && (
          <SemesterBookPayment
            book={book}
            index={index}
            catalog={catalog}
            prices={prices}
            update={update}
          />
        )}
        <RemoveBook label={label} onRemove={remove} />
      </div>
      <BookTimingFields {...{ planOnly, book, material, index, periods, update, catalog }} />
      {book.acquisition && prices && (
        <div className={styles.bookBody}>
          <BookSchedule
            label={label}
            terms={book.acquisition}
            prices={prices}
            firstDueDate={defaultDueDate}
            planOnly={planOnly}
            change={(terms) => update({ ...book, acquisition: terms })}
          />
          <BookScholarship
            terms={book.acquisition}
            change={(terms) => update({ ...book, acquisition: terms })}
          />
        </div>
      )}
    </article>
  );
}

function RemoveBook({ label, onRemove }: { label: string; onRemove: () => void }): ReactElement {
  return (
    <div className={styles.removeBook}>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={formatMessage(copyPt.formatRemoveFromTheContract, label)}
        onClick={onRemove}
      >
        <Trash2 aria-hidden="true" />
      </Button>
    </div>
  );
}

function BookTiming({
  book,
  index,
  periods,
  onChange,
}: Pick<BookRowProps, "book" | "index" | "periods"> & {
  onChange: (value: string) => void;
}): ReactElement {
  return (
    <div className={styles.bookBody}>
      <SelectControl
        name={`book-timing-${index}`}
        label={copyPt.expectedPurchase}
        value={String(book.acquisitionSemester ?? "open")}
        choices={[
          { value: "open", label: copyPt.openDate },
          ...Array.from({ length: periods }, (_entry, semesterIndex) => ({
            value: String(semesterIndex + 1),
            label: formatMessage(copyPt.formatInSemester, semesterIndex + 1),
          })),
        ]}
        onChange={onChange}
      />
      <p className={styles.quiet}>{copyPt.reservedInTheContractAtNoChargeYouCan}</p>
    </div>
  );
}

/** A new agreed price; a manual split no longer adds up, so it returns to the even split. */
function repricedBook(
  book: Book,
  { next, prices }: { next: number | null; prices: SetupMaterial["prices"]["data"] },
): { book: Book; error: string } {
  const terms = book.acquisition;
  if (!terms || !prices) return { book: { ...book, agreedPriceCents: next }, error: "" };
  const candidate: ContractMaterialInput = {
    ...terms,
    priceOverrideCents: next ?? undefined,
    schedule: terms.schedule && withoutAmounts(terms.schedule),
  };
  let error = "";
  try {
    bookQuote(candidate, prices);
  } catch (error_) {
    error = error_ instanceof Error ? error_.message : copyPt.checkTheBookPrice;
  }
  return { book: { ...book, acquisition: candidate }, error };
}

function BookPrice({
  book,
  index,
  prices,
  update,
}: Pick<BookRowProps, "book" | "index" | "update"> & {
  prices: SetupMaterial["prices"]["data"];
}): ReactElement {
  const [error, setError] = useState("");
  const terms = book.acquisition;
  const reference = terms && prices ? bookQuote(terms, prices).reference : null;
  const value = terms ? (terms.priceOverrideCents ?? reference) : (book.agreedPriceCents ?? null);
  return (
    <Field name={`book-price-${index}`} render={<div className={styles.price} />}>
      <Label>{copyPt.combinedValue}</Label>
      <CurrencyInput
        size="compact-responsive"
        name={`book-price-${index}`}
        value={value}
        invalid={Boolean(error)}
        onValueChange={(next) => {
          const repriced = repricedBook(book, { next, prices });
          setError(repriced.error);
          update(repriced.book);
        }}
      />
      {error ? (
        <FieldError match>{error}</FieldError>
      ) : (
        reference !== null &&
        value !== reference && (
          <small className={styles.quiet}>
            {copyPt.table} {money(reference)}
          </small>
        )
      )}
    </Field>
  );
}

function SemesterBookPayment({
  book,
  index,
  catalog,
  prices,
  update,
}: Pick<BookRowProps, "book" | "index" | "catalog" | "update"> & {
  prices: SetupMaterial["prices"]["data"];
}): ReactElement {
  const paymentMode = book.acquisition ? "now" : "later";
  const deferredValue = index === 0 ? "1" : "open";
  return (
    <div className={styles.mode}>
      <span className={styles.modeLabel}>{copyPt.charge}</span>
      <SegmentedControl
        size="sm"
        aria-label={formatMessage(copyPt.formatChargeForBook, index + 1)}
        disabled={!book.stageId}
        value={book.stageId ? paymentMode : null}
        onValueChange={(mode) => {
          if (!mode) return;
          const value = mode === "now" ? "now" : deferredValue;
          update(bookForPayment({ book, value, catalog, prices }));
        }}
      >
        <SegmentedControlItem value="later">{copyPt.planOnly}</SegmentedControlItem>
        <SegmentedControlItem value="now" disabled={!book.stageId || !prices}>
          {copyPt.createReceivable}
        </SegmentedControlItem>
      </SegmentedControl>
    </div>
  );
}

function bookForPayment({
  book,
  value,
  catalog,
  prices,
  planOnly = false,
}: {
  book: Book;
  value: string;
  catalog: NonNullable<SetupMaterial["stages"]["data"]>;
  prices: SetupMaterial["prices"]["data"];
  planOnly?: boolean;
}): Book {
  const stage = catalog.find((stage) => stage.id === book.stageId);
  if (value === "now" && stage && prices) {
    return {
      stageId: book.stageId,
      acquisitionSemester: null,
      acquisition: {
        ...initialBookTerms(stage, prices),
        receivedMethod: undefined,
        schedule: [planOnly ? plannedScheduleLine : { method: "PIX", externalInstallments: 1 }],
        priceOverrideCents: book.agreedPriceCents ?? undefined,
      },
    };
  }
  return {
    stageId: book.stageId,
    agreedPriceCents: book.agreedPriceCents ?? book.acquisition?.priceOverrideCents,
    acquisitionSemester: Number(value) || null,
  };
}

export function SemesterBookSearch({
  index,
  catalog,
  selected,
  pending,
  failed,
  onChange,
}: {
  index: number;
  catalog: NonNullable<SetupMaterial["stages"]["data"]>;
  selected: string[];
  pending: boolean;
  failed: boolean;
  onChange: (id: string) => void;
}): ReactElement {
  const [query, setQuery] = useState("");
  const books = materialBookOptions(catalog);
  const id = selected[index] ?? "";
  const choose = (id: string): void => {
    onChange(id);
    setQuery("");
  };
  return (
    <MaterialBookSelection
      {...{ index, selected, id, books, query, setQuery, pending, failed }}
      value={books.find((book) => book.id === id) ?? null}
      select={choose}
      remove={() => choose("")}
      errors={{}}
    />
  );
}
