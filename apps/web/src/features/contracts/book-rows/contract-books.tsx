"use client";

import { Button, InlineSkeleton } from "@lazuli/ui";
import { BookOpen, CircleAlert, Plus, UnfoldVertical } from "lucide-react";
import { useEffect, useState, type ReactElement } from "react";

import motion from "~/features/shared/form-motion.module.css";
import { MoreBelow, useMoreBelow } from "~/features/shared/more-below";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { BookPicker } from "./book-picker";
import { BookIssue, BookRow } from "./book-row";
import {
  bookView,
  newBook,
  type BookPeriod,
  type BookPrices,
  type BookStage,
  type ContractBook,
} from "./book-rows-model";
import styles from "./book-rows.module.css";

/** Long enough for the new line to exist and for the folded one to open. */
const SETTLE_MS = 300;

export type BookCatalog = {
  stages: readonly BookStage[];
  /** Null when the school has no price list yet. */
  prices: BookPrices | null;
  loading: boolean;
  failed: boolean;
  retry: () => void;
};

export type ContractBooksProps = {
  books: readonly ContractBook[];
  onChange: (books: ContractBook[]) => void;
  catalog: BookCatalog;
  period: BookPeriod;
  /** Stage of the student, when it is known: its book leads the list. */
  suggested: string | null;
  attempted: boolean;
  error?: string | undefined;
  /** Folds the groups above; absent when they already are. */
  onRoom?: (() => void) | undefined;
  onUndoRoom?: (() => void) | undefined;
};

/** The first line with a problem, which is written on that line. */
function brokenBook(
  books: readonly ContractBook[],
  { prices, period }: { prices: BookPrices; period: BookPeriod },
): ContractBook | undefined {
  return books.find((book) => {
    const view = bookView(book, { prices, period });
    return Boolean(view.issue || view.pending);
  });
}

function NoBooks({ stage }: { stage: BookStage | undefined }): ReactElement {
  return (
    <div className={`${styles.empty} ${motion.enter}`}>
      <BookOpen aria-hidden="true" className="size-5" />
      <p>
        <strong>{copyPt.noBooksInThisContract}</strong>{" "}
        {stage
          ? formatMessage(copyPt.formatTheChosenStageUsesIfTheStudentAlreadyHas, stage.name)
          : copyPt.addOneNowOrLeaveItUntilTheStage}
      </p>
    </div>
  );
}

/** Without a price there is nothing to charge, so books wait for the list. */
function Unavailable({ catalog }: { catalog: BookCatalog }): ReactElement {
  return (
    <div className={`${styles.empty} ${motion.enter}`} role="status">
      <CircleAlert aria-hidden="true" className="size-5" />
      <p>{catalog.failed ? copyPt.couldNotLoadPrices : copyPt.materialPriceMissingForReceivable}</p>
      {catalog.failed ? (
        <Button onClick={catalog.retry} size="sm" type="button" variant="ghost">
          {copyPt.tryAgain2}
        </Button>
      ) : null}
    </div>
  );
}

function LoadingBooks(): ReactElement {
  return (
    <div aria-busy="true" className={styles.loading}>
      <p className="sr-only" role="status">
        {copyPt.loadingBooksAndPrices}
      </p>
      <InlineSkeleton className="h-9 w-full" shape="block" />
      <InlineSkeleton className="h-9 w-full" shape="block" />
    </div>
  );
}

function Heading({ count, children }: { count: number; children: ReactElement }): ReactElement {
  const label = count > 1 ? formatMessage(copyPt.formatBooks, count) : "";
  return (
    <div className={styles.head}>
      <p>
        {copyPt.materials}
        {label ? (
          <small className={motion.value} key={label}>
            {label}
          </small>
        ) : null}
      </p>
      {children}
    </div>
  );
}

function BookList({
  books,
  onChange,
  catalog,
  prices,
  period,
  suggested,
  attempted,
  onRoom,
  arrived,
}: ContractBooksProps & { prices: BookPrices; arrived: string | null }): ReactElement {
  const methods = trpc.finance.paymentMethods.useQuery();
  const [open, setOpen] = useState<string | null>(null);
  const more = useMoreBelow(books.length);
  const taken = books.map((book) => book.stageId);
  const broken = attempted ? brokenBook(books, { prices, period })?.stageId : undefined;
  const shown = open ?? broken ?? null;

  /* The line someone just added or opened comes into sight. */
  const { ref } = more;
  useEffect(() => {
    const id = arrived ?? shown;
    if (!id) return;
    const timer = globalThis.setTimeout(
      () =>
        ref.current
          ?.querySelector(`[data-book="${id}"]`)
          ?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
      SETTLE_MS,
    );
    return () => globalThis.clearTimeout(timer);
  }, [arrived, shown, ref]);

  return (
    <div className={styles.table}>
      <div aria-hidden="true" className={styles.columns}>
        <span>{copyPt.book}</span>
        <span>{copyPt.amount}</span>
        <span>{copyPt.scholarship}</span>
        <span>{copyPt.installments}</span>
        <span>{copyPt.dueDates}</span>
      </div>
      <div className={styles.scroll}>
        <ul className={`${styles.books} scrollbar-subtle`} ref={ref}>
          {books.map((book, index) => (
            <BookRow
              attempted={attempted}
              book={book}
              key={book.stageId}
              methods={methods.data ?? []}
              onChange={(next) => {
                if (next.stageId !== book.stageId && shown === book.stageId) setOpen(next.stageId);
                onChange(books.map((item, at) => (at === index ? next : item)));
              }}
              onRemove={() => onChange(books.filter((_item, at) => at !== index))}
              onToggle={() => setOpen(shown === book.stageId ? "" : book.stageId)}
              open={shown === book.stageId}
              period={period}
              prices={prices}
              stages={catalog.stages}
              suggested={suggested}
              taken={taken}
            />
          ))}
        </ul>
        <MoreBelow more={more} noun={[copyPt.book2, copyPt.books2]} onRoom={onRoom} />
      </div>
      {methods.isError ? (
        <p className={styles.issue} role="alert">
          {copyPt.couldNotLoadPaymentForms}
        </p>
      ) : null}
    </div>
  );
}

function BookActions({
  books,
  catalog: { prices, stages },
  suggested,
  onUndoRoom,
  onAdd,
}: ContractBooksProps & { onAdd: (stageId: string) => void }): ReactElement {
  return (
    <>
      {onUndoRoom ? (
        <div className={`ml-auto ${motion.enter}`}>
          <Button onClick={onUndoRoom} size="sm" type="button" variant="ghost">
            <UnfoldVertical aria-hidden="true" />
            {copyPt.reopenSections}
          </Button>
        </div>
      ) : null}
      {prices ? (
        <BookPicker
          label={copyPt.addBook}
          onPick={onAdd}
          prices={prices}
          stages={stages}
          suggested={suggested}
          taken={books.map((book) => book.stageId)}
          trigger={
            <Button size="sm" type="button" variant="secondary">
              <Plus aria-hidden="true" />
              {copyPt.addBook}
            </Button>
          }
        />
      ) : null}
    </>
  );
}

function BooksContent(props: ContractBooksProps & { arrived: string | null }): ReactElement {
  const { books, catalog, suggested } = props;
  const { prices, stages } = catalog;
  if (catalog.loading) return <LoadingBooks />;
  if (!prices) return <Unavailable catalog={catalog} />;
  if (books.length > 0) return <BookList {...props} prices={prices} />;
  return <NoBooks stage={stages.find((item) => item.id === suggested)} />;
}

/** The books of a contract: one line per book, and only this list scrolls. */
export function ContractBooks(props: ContractBooksProps): ReactElement {
  const { books, onChange, catalog, period, attempted, error } = props;
  const [arrived, setArrived] = useState<string | null>(null);
  const { prices, stages } = catalog;
  const onTheLines = attempted && prices && brokenBook(books, { prices, period });
  const add = (id: string): void => {
    const stage = stages.find((item) => item.id === id);
    if (!stage || !prices) return;
    onChange([...books, newBook(stage, prices)]);
    setArrived(id);
  };
  return (
    <fieldset aria-label={copyPt.materials} className={styles.section}>
      <Heading count={books.length}>
        <BookActions {...props} onAdd={add} />
      </Heading>
      <div className={styles.content}>
        <BooksContent {...props} arrived={arrived} />
        {error && !onTheLines ? <BookIssue>{error}</BookIssue> : null}
      </div>
    </fieldset>
  );
}
