"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { Button, CurrencyInput, Field, FieldError, InlineSkeleton, Label } from "@lazuli/ui";
import { Plus, Trash2 } from "lucide-react";
import { bookQuote } from "./book-agreement";
import { BookScholarship } from "./book-scholarship";
import { initialScheduleLine, plannedScheduleLine, withoutAmounts } from "./book-schedule-model";
import styles from "./material-plan.module.css";
import { MaterialBookSelection } from "./material-book-fields";
import { materialBookOptions } from "./material-book-options";
import { initialBookTerms } from "./book-receipt-terms";
import { BookSchedule } from "./book-schedule";
import { useEffect, useState, type ReactElement } from "react";
import type { ContractMaterialInput } from "@lazuli/validators";
import type { FormProps } from "./contract-form-fields";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { parseDateBR } from "~/lib/masks";
import type { SetupMaterial } from "./contract-setup-material";

type Book = {
  stageId: string | null;
  /** Only older contracts hold a forecast; every book added here becomes a receivable. */
  acquisitionSemester: null;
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
  planOnly = false,
  billingDueDate,
  contractId,
  material,
}: Pick<FormProps, "fields" | "change" | "errors"> & {
  material: SetupMaterial;
  /** Always true: "Planejar material" still passes it. Drop it together with that screen. */
  requireReceivable?: true;
  /** The receivable only plans the payment: nominal value, optional method, no card terms. */
  planOnly?: boolean;
  billingDueDate?: string | undefined;
  /** Contract whose planned books lend their agreed price: the one being planned or renewed. */
  contractId?: string | undefined;
}): ReactElement {
  const catalog = material.stages.data ?? [];
  const rows = draftBooks({ fields, material, planOnly, contractId });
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
          planOnly={planOnly}
          carried={
            planOnly && Boolean(plannedBook({ material, contractId, stageId: book.stageId }))
          }
          defaultDueDate={defaultDueDate}
          remove={() => save(rows.filter((_book, position) => position !== index))}
          catalog={catalog}
          material={material}
          update={(row) => save(rows.map((old, position) => (position === index ? row : old)))}
        />
      ))}
      {errors.materialBooks && (
        // Invalid and focusable, so a refused step scrolls here instead of failing out of sight.
        <p role="alert" tabIndex={-1} aria-invalid="true" className={styles.issue}>
          {errors.materialBooks}
        </p>
      )}
      <Button
        type="button"
        variant="secondary"
        className="justify-self-start"
        onClick={() => save([...rows, { stageId: null, acquisitionSemester: null }])}
      >
        <Plus aria-hidden="true" /> {copyPt.addBook}
      </Button>
    </section>
  );
}

/** Prices the suggested books before their step is opened, so the total is right from the start. */
export function usePricedBooks({
  enabled,
  fields,
  change,
  material,
  contractId,
}: Pick<FormProps, "fields" | "change"> & {
  enabled: boolean;
  material: SetupMaterial;
  contractId: string | undefined;
}): void {
  const priced = enabled
    ? JSON.stringify(draftBooks({ fields, material, planOnly: true, contractId }))
    : fields.materialBooks;
  useEffect(() => {
    if (priced !== undefined && fields.materialBooks !== priced) change("materialBooks", priced);
  }, [change, fields.materialBooks, priced]);
}

/** Books of the draft; the first visit seeds them from the stage suggestions and the price table. */
function draftBooks({
  fields,
  material,
  planOnly,
  contractId,
}: {
  fields: FormProps["fields"];
  material: SetupMaterial;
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
        acquisitionSemester: null,
      },
      { material, planOnly, contractId },
    ),
  );
}

/** The book this contract planned and never sold, if any. */
function plannedBook({
  material,
  contractId,
  stageId,
}: {
  material: SetupMaterial;
  contractId: string | undefined;
  stageId: string | null;
}): NonNullable<SetupMaterial["status"]["data"]>["plannedBooks"][number] | undefined {
  if (!contractId || !stageId) return undefined;
  return material.status.data?.plannedBooks.find(
    (item) =>
      item.contractId === contractId &&
      item.stageId === stageId &&
      !item.acquired &&
      !item.awaitingPayment,
  );
}

/** Turns a chosen book into a receivable as soon as its price is known. */
function seededBook(
  book: Book,
  {
    material,
    planOnly,
    contractId,
  }: { material: SetupMaterial; planOnly: boolean; contractId: string | undefined },
): Book {
  const stage = material.stages.data?.find((item) => item.id === book.stageId);
  const prices = material.prices.data;
  if (!stage || !prices || book.acquisition) return book;
  const agreedPriceCents =
    book.agreedPriceCents ??
    plannedBook({ material, contractId, stageId: stage.id })?.agreedPriceCents;
  return {
    stageId: stage.id,
    acquisitionSemester: null,
    acquisition: {
      ...initialBookTerms(stage, prices),
      receivedMethod: undefined,
      schedule: [planOnly ? plannedScheduleLine : initialScheduleLine],
      priceOverrideCents: agreedPriceCents ?? undefined,
    },
  };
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
  planOnly: boolean;
  /** Planned by the contract being renewed and never charged. */
  carried: boolean;
  defaultDueDate: string;
  remove: () => void;
  catalog: NonNullable<SetupMaterial["stages"]["data"]>;
  material: SetupMaterial;
  update: (book: Book) => void;
};

/** The receivable needs the price list: say whether it is loading, failed or missing. */
function BookWithoutPrice({ prices }: { prices: SetupMaterial["prices"] }): ReactElement | null {
  if (prices.isLoading) return <InlineSkeleton shape="block" className="h-9 w-full" />;
  if (prices.data) return null;
  return (
    <p role="status" className={styles.quiet}>
      {prices.isError ? copyPt.couldNotLoadPrices : copyPt.materialPriceMissingForReceivable}
    </p>
  );
}

function SemesterBookRow({
  book,
  index,
  rows,
  planOnly,
  carried,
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
          onChange={(stageId) => update({ stageId: stageId || null, acquisitionSemester: null })}
        />
        {book.stageId && <BookPrice book={book} index={index} prices={prices} update={update} />}
        <RemoveBook label={label} onRemove={remove} />
      </div>
      {carried && <p className={styles.quiet}>{copyPt.bookPlannedInPreviousContract}</p>}
      {book.stageId && !book.acquisition && <BookWithoutPrice prices={material.prices} />}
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
