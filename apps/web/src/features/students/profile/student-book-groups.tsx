"use client";
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import { BookOpen, ChevronDown, DollarSign, Plus, Trash2 } from "lucide-react";
import { Badge, Button, DataTable, InlineSkeleton } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import { Meter, type Tone } from "~/features/analytics/meter";
import motion from "~/features/catalog-blocks/motion.module.css";
import type { InstallmentSituation } from "~/features/installments/column-policy";
import { INSTALLMENT_STATUS_LABELS } from "~/features/installments/filters";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { CancelMaterialTarget } from "./cancel-material-dialog";
import { chargeColumns, type ChargeHandlers } from "./charge-columns";
import styles from "./student-book-groups.module.css";

export type StudentBooks = RouterOutputs["finance"]["studentBooks"];
export type BookGroup = StudentBooks["groups"][number];
export type PlannedBook = StudentBooks["planned"][number];

export function openRows(group: BookGroup): BookGroup["rows"] {
  return group.rows.filter((row) => row.collectibleBalanceCents > 0);
}

type Shared = {
  situations: InstallmentSituation[];
  handlers: ChargeHandlers;
  onCancel: (target: CancelMaterialTarget) => void;
};

/** Books stay above the paginated table, so paging never splits or hides one. */
export function StudentBookGroups({
  books,
  situations,
  opened,
  highlighted,
  onToggle,
  onCharge,
  onRemovePlanned,
  handlers,
  onCancel,
}: Shared & {
  books: StudentBooks;
  opened: ReadonlySet<string>;
  /** Arrived from a link about the books: bring them into view. */
  highlighted: boolean;
  onToggle: (orderId: string) => void;
  onCharge: (book: PlannedBook) => void;
  onRemovePlanned: (book: PlannedBook) => void;
}): ReactElement | null {
  const list = useRef<HTMLUListElement>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    if (highlighted) list.current?.scrollIntoView({ block: "center" });
  }, [highlighted]);
  const filtering = situations.length > 0;
  const groups = books.groups.filter(
    (group) => !filtering || group.rows.some((row) => situations.includes(row.status)),
  );
  const past = groups.filter((group) => openRows(group).length === 0 && !group.inUse);
  // Years of paid books would push the open charges down: they fold into one line.
  const folded = !filtering && past.length > 1 && !all;
  const shown = folded ? groups.filter((group) => !past.includes(group)) : groups;
  const planned = filtering ? [] : books.planned;
  if (groups.length === 0 && planned.length === 0) return null;
  return (
    <ul ref={list} className={`${styles.books} ${motion.stagger}`}>
      {planned.map((book) => (
        <Planned
          key={`${book.contractId}-${book.semester}`}
          book={book}
          term={handlers.contractTerms?.get(book.contractId)}
          onCharge={onCharge}
          onRemove={onRemovePlanned}
        />
      ))}
      {shown.map((group) => (
        <Book
          key={group.orderId}
          {...{ group, situations, handlers, onCancel }}
          open={opened.has(group.orderId)}
          onToggle={() => onToggle(group.orderId)}
        />
      ))}
      {folded && (
        <li>
          <Button size="sm" variant="text" onClick={() => setAll(true)}>
            {formatMessage(copyPt.formatShowBooksAlreadyPaid, past.length)}
          </Button>
        </li>
      )}
    </ul>
  );
}

/** Promised by an older contract and never charged; the sale starts from here. */
function Planned({
  book,
  term,
  onCharge,
  onRemove,
}: {
  book: PlannedBook;
  term: string | undefined;
  onCharge: (book: PlannedBook) => void;
  onRemove: (book: PlannedBook) => void;
}): ReactElement {
  const name = book.name ?? copyPt.bookToSet;
  return (
    <li className={styles.book}>
      <div className={styles.bookRow}>
        <div className={styles.bookFacts}>
          <BookOpen aria-hidden="true" className={styles.bookIcon} />
          <span className={styles.bookName}>
            <strong>{name}</strong>
            <small>
              {book.acquisitionSemester
                ? formatMessage(copyPt.formatAgreedForSemester, book.acquisitionSemester)
                : copyPt.agreedInTheContract}
              {term && ` · ${term}`}
            </small>
          </span>
          <span className={styles.bookPaid}>
            {book.agreedPriceCents !== null && <strong>{money(book.agreedPriceCents)}</strong>}
          </span>
          <span className={styles.bookNext}>
            <Badge variant="warning">{copyPt.noCharge}</Badge>
          </span>
        </div>
        <div className={styles.bookAction}>
          <Button
            size="sm"
            variant="secondary"
            aria-label={formatMessage(copyPt.formatCreateChargeFor, name)}
            onClick={() => onCharge(book)}
          >
            <Plus aria-hidden="true" /> {copyPt.createCharge}
          </Button>
          {/* Rare and destructive: an icon beside the charge, named in full for screen readers. */}
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={formatMessage(copyPt.formatRemovePlannedBookNamed, name)}
            title={copyPt.restructureRemove}
            onClick={() => onRemove(book)}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      </div>
    </li>
  );
}

/** Splitting a total leaves cents of difference between installments that read as equal. */
const CENTS_PER_REAL = 100;
/** The rows arrive with their book, so this table never fails on its own. */
const noRetry = (): void => {};

type Standing = {
  status: string;
  tone: Tone;
  variant: "success" | "destructive" | "info" | "neutral";
};

function standing(group: BookGroup): Standing {
  const open = openRows(group);
  if (open.some((row) => row.status === "OVERDUE"))
    return { status: copyPt.overdue3, tone: "danger", variant: "destructive" };
  if (open.length > 0) return { status: copyPt.upcoming, tone: "info", variant: "info" };
  if (group.rows.length === 0)
    return { status: copyPt.fullScholarship, tone: "muted", variant: "neutral" };
  return group.rows.some((row) => row.paidAmountCents > 0)
    ? { status: copyPt.paidInFull, tone: "success", variant: "success" }
    : { status: INSTALLMENT_STATUS_LABELS.WAIVED, tone: "muted", variant: "neutral" };
}

function terms({ rows }: BookGroup): string {
  const last = rows.at(-1);
  if (!last) return copyPt.noCharge;
  if (rows.length === 1) return copyPt.upfront;
  const even = rows.every(
    (row) => Math.abs(row.originalAmountCents - last.originalAmountCents) < CENTS_PER_REAL,
  );
  return even
    ? formatMessage(copyPt.formatInstallmentsOf2, rows.length, money(rows[0]!.originalAmountCents))
    : formatMessage(copyPt.formatInstallments, rows.length);
}

function nextLine(group: BookGroup): string {
  const [next] = openRows(group);
  if (!next) {
    const paidOn = group.rows
      .flatMap((row) => row.paidOn ?? [])
      .toSorted((left, right) => left.localeCompare(right))
      .at(-1);
    return paidOn ? formatMessage(copyPt.formatPaidOn, formatDateOnlyBR(paidOn)) : "";
  }
  const date = formatDateOnlyBR(next.dueDate);
  if (next.status !== "OVERDUE") return formatMessage(copyPt.formatNextOn, date);
  return next.overdueDays === 1
    ? formatMessage(copyPt.formatWasDueOn1DayLate, date)
    : formatMessage(copyPt.formatWasDueOnDaysLate, date, next.overdueDays);
}

function Book({
  group,
  situations,
  open,
  onToggle,
  handlers,
  onCancel,
}: Shared & { group: BookGroup; open: boolean; onToggle: () => void }): ReactElement {
  const panelId = useId();
  const name = group.name ?? copyPt.educationalMaterial;
  const [next] = openRows(group);
  const rows = group.rows
    .filter((row) => situations.length === 0 || situations.includes(row.status))
    .map((row) => ({ ...row, id: row.installmentId }));
  const charged = group.rows.length > 0;
  return (
    <li className={styles.book} data-open={open}>
      <div className={styles.bookRow}>
        <button
          type="button"
          className={styles.bookToggle}
          aria-expanded={charged ? open : undefined}
          aria-controls={charged ? panelId : undefined}
          disabled={!charged}
          onClick={onToggle}
        >
          <BookFacts {...{ group, name }} term={handlers.contractTerms?.get(group.orderId)} />
          <ChevronDown aria-hidden="true" className={`${styles.bookChevron} ${motion.chevron}`} />
        </button>
        <div className={styles.bookAction}>
          {next && !open && (
            <Button
              size="sm"
              variant={next.installmentId === handlers.priorityId ? "primary" : "secondary"}
              aria-label={formatMessage(
                copyPt.formatReceiveInstallmentOf,
                name,
                next.sequenceNumber,
                next.scheduleTotal,
              )}
              onClick={() => handlers.onReceive(next)}
            >
              <DollarSign aria-hidden="true" /> {copyPt.receive}
            </Button>
          )}
        </div>
      </div>
      <div id={panelId} className={motion.expand} data-open={open} inert={!open}>
        <div>
          <div className={styles.bookTable}>
            <DataTable
              label={formatMessage(copyPt.formatInstallmentsOf, name)}
              columns={chargeColumns(handlers, { situations, book: true })}
              state={{ kind: "data", rows }}
              onRetry={noRetry}
              errorTitle=""
              empty={{ title: "", description: "" }}
            />
            <CancelMaterial {...{ group, name, onCancel }} />
          </div>
        </div>
      </div>
    </li>
  );
}

/** Rare and destructive: it stays below the installments, apart from the receiving actions. */
function CancelMaterial({
  group,
  name,
  onCancel,
}: {
  group: BookGroup;
  name: string;
  onCancel: Shared["onCancel"];
}): ReactElement {
  const paid = group.rows.some((row) => row.paidAmountCents > 0);
  const openCents = openRows(group).reduce((sum, row) => sum + row.collectibleBalanceCents, 0);
  const hintId = `cancel-material-hint-${group.orderId}`;
  return (
    <div className={styles.bookCancel}>
      <Button
        size="sm"
        variant="ghost"
        disabled={paid}
        aria-describedby={paid ? hintId : undefined}
        aria-label={formatMessage(copyPt.formatCancelMaterialNamed, name)}
        onClick={() => onCancel({ orderId: group.orderId, name, openCents })}
      >
        <Trash2 aria-hidden="true" /> {copyPt.cancelMaterial}
      </Button>
      {paid && <small id={hintId}>{copyPt.cancelMaterialPaidHint}</small>}
    </div>
  );
}

function BookFacts({
  group,
  name,
  term,
}: {
  group: BookGroup;
  name: string;
  term: string | undefined;
}): ReactElement {
  const charged = group.rows.filter((row) => row.status !== "WAIVED");
  const total = charged.reduce((sum, row) => sum + row.expectedAmountCents, 0);
  const paid = charged.reduce((sum, row) => sum + row.paidAmountCents, 0);
  const { status, tone, variant } = standing(group);
  return (
    <>
      <BookOpen aria-hidden="true" className={styles.bookIcon} />
      <span className={styles.bookName}>
        <strong>{name}</strong>
        <small>
          {terms(group)}
          {group.inUse && ` · ${copyPt.bookInUse}`}
          {term && ` · ${term}`}
        </small>
      </span>
      <span className={styles.bookPaid}>
        {total > 0 && (
          <>
            <span>
              <strong>{money(paid)}</strong> {copyPt.of} {money(total)}
            </span>
            <Meter
              value={paid / total}
              tone={tone}
              label={formatMessage(copyPt.formatPaidOf, money(paid), money(total))}
            />
          </>
        )}
      </span>
      <span className={styles.bookNext}>
        <Badge variant={variant}>{status}</Badge>
        <small>{nextLine(group)}</small>
      </span>
    </>
  );
}

/** One line in the place of the books: most students have a single one to show. */
export function BookGroupsLoading(): ReactElement {
  return (
    <div className={styles.book} role="status" aria-label={copyPt.loadingBooks}>
      <div className={styles.bookRow}>
        <div className={styles.bookFacts}>
          <BookOpen aria-hidden="true" className={styles.bookIcon} />
          <span className={styles.bookName}>
            <strong>
              <InlineSkeleton className="w-32 max-w-full" />
            </strong>
            <small>
              <InlineSkeleton className="w-40 max-w-full" />
            </small>
          </span>
          <span className={styles.bookPaid}>
            <InlineSkeleton className="w-44 max-w-full" />
          </span>
          <span className={styles.bookNext}>
            <InlineSkeleton className="w-48 max-w-full" />
          </span>
        </div>
        <div className={styles.bookAction} />
      </div>
    </div>
  );
}
