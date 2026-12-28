"use client";

import { Button, CurrencyInput, Input } from "@lazuli/ui";
import { ChevronDown, ChevronsUpDown, Trash2 } from "lucide-react";
import { useId, useState, type ReactElement, type ReactNode } from "react";

import motion from "~/features/shared/form-motion.module.css";
import { formatBRLFromCents as money } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { PaymentMethodOption } from "../book-schedule-model";
import { Installments } from "./book-installments";
import { BookPicker } from "./book-picker";
import {
  bookView,
  duePeriod,
  reasonMissing,
  splitLabel,
  swapBook,
  withBookPrice,
  withBookReason,
  withBookScholarship,
  withInstallments,
  type BookPeriod,
  type BookPrices,
  type BookStage,
  type BookView,
  type ContractBook,
} from "./book-rows-model";
import styles from "./book-rows.module.css";

const FULL = 100;
const COUNT_DIGITS = 2;
const PERCENT_TEXT = /^\d{0,3}(?:,\d{0,4})?$/u;

export type BookRowProps = {
  book: ContractBook;
  stages: readonly BookStage[];
  prices: BookPrices;
  methods: readonly PaymentMethodOption[];
  period: BookPeriod;
  taken: readonly string[];
  suggested: string | null;
  /** The person tried to move on: what is missing shows in red. */
  attempted: boolean;
  open: boolean;
  onToggle: () => void;
  onChange: (book: ContractBook) => void;
  onRemove: () => void;
};

function Cell({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <div className={styles.cell}>
      <span aria-hidden="true">{label}</span>
      {children}
    </div>
  );
}

function PriceCell({
  book,
  view,
  name,
  onChange,
}: {
  book: ContractBook;
  view: BookView;
  name: string;
  onChange: (book: ContractBook) => void;
}): ReactElement {
  const table = formatMessage(copyPt.formatListPrice, money(view.referenceCents));
  const negotiated = view.priceCents !== view.referenceCents;
  return (
    <Cell label={copyPt.amount}>
      <CurrencyInput
        aria-label={formatMessage(copyPt.formatPriceOf, name)}
        autoComplete="off"
        name="bookPrice"
        onValueChange={(cents) => onChange(withBookPrice(book, cents))}
        placeholder={copyPt.r000}
        title={negotiated ? table : undefined}
        value={view.priceCents}
      />
    </Cell>
  );
}

function ScholarshipCell({
  book,
  name,
  onChange,
}: {
  book: ContractBook;
  name: string;
  onChange: (book: ContractBook) => void;
}): ReactElement {
  const [typed, setTyped] = useState<string | null>(null);
  const stored = String(book.acquisition.scholarshipPct ?? "").replace(".", ",");
  return (
    <Cell label={copyPt.scholarship}>
      <div className={styles.suffix}>
        <Input
          aria-label={formatMessage(copyPt.formatScholarshipForAsAPercentage, name)}
          autoComplete="off"
          inputMode="decimal"
          name="bookScholarship"
          onBlur={() => setTyped(null)}
          onChange={(event) => {
            const text = event.target.value.replace(".", ",");
            const value = Number(text.replace(",", "."));
            if (!PERCENT_TEXT.test(text) || value > FULL) return;
            setTyped(text);
            onChange(withBookScholarship(book, value));
          }}
          placeholder="0"
          value={typed ?? stored}
        />
        <span aria-hidden="true">%</span>
      </div>
    </Cell>
  );
}

function CountCell({
  book,
  count,
  name,
  onChange,
}: {
  book: ContractBook;
  count: number;
  name: string;
  onChange: (book: ContractBook) => void;
}): ReactElement {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <Cell label={copyPt.installments}>
      <Input
        aria-label={formatMessage(copyPt.formatInstallmentsOf, name)}
        autoComplete="off"
        inputMode="numeric"
        name="bookInstallments"
        onBlur={() => setTyped(null)}
        onChange={(event) => {
          const text = event.target.value.replaceAll(/\D/gu, "").slice(0, COUNT_DIGITS);
          setTyped(text);
          if (Number(text) > 0) onChange(withInstallments(book, Number(text)));
        }}
        onFocus={(event) => event.target.select()}
        placeholder="1"
        value={typed ?? String(count)}
      />
    </Cell>
  );
}

function DueSummary({
  view,
  methods,
  name,
  plan,
  invalid,
  open,
  onToggle,
}: {
  view: BookView;
  methods: readonly PaymentMethodOption[];
  name: string;
  plan: string;
  invalid: boolean;
  open: boolean;
  onToggle: () => void;
}): ReactElement {
  const period = duePeriod(view.lines);
  const split = splitLabel(view, methods);
  return (
    <Cell label={copyPt.dueDates}>
      <button
        aria-controls={plan}
        aria-expanded={open}
        aria-label={formatMessage(copyPt.formatDueDatesOf, name, period)}
        className={styles.summary}
        data-invalid={invalid || undefined}
        onClick={onToggle}
        type="button"
      >
        <span>
          <strong className={motion.value} key={period}>
            {period}
          </strong>
          <small className={motion.value} key={split}>
            {split}
          </small>
        </span>
        <ChevronDown aria-hidden="true" className="size-4" />
      </button>
    </Cell>
  );
}

/** Why the book is cheaper for this student. It shows up with the scholarship and goes with it. */
function ScholarshipReason({
  book,
  name,
  invalid,
  onChange,
}: {
  book: ContractBook;
  name: string;
  invalid: boolean;
  onChange: (book: ContractBook) => void;
}): ReactElement | null {
  if (!book.acquisition.scholarshipPct) return null;
  return (
    <div className={`${styles.reason} ${motion.enter}`}>
      <span aria-hidden="true">{copyPt.reasonForTheScholarship}</span>
      <Input
        aria-label={formatMessage(copyPt.formatReasonForTheScholarshipOf, name)}
        autoComplete="off"
        invalid={invalid}
        maxLength={5000}
        name="bookScholarshipReason"
        onChange={(event) => onChange(withBookReason(book, event.target.value))}
        placeholder={copyPt.eGSchoolAgreement}
        value={book.acquisition.scholarshipAgreement ?? ""}
      />
    </div>
  );
}

/** The name of the book is also the way to change it. */
function NameCell({ name, ...props }: BookRowProps & { name: string }): ReactElement {
  const { book, stages, prices, onChange } = props;
  return (
    <Cell label={copyPt.book}>
      <BookPicker
        label={formatMessage(copyPt.formatChange, name)}
        onPick={(id) => {
          const next = stages.find((item) => item.id === id);
          if (next && id !== book.stageId) onChange(swapBook(book, { stage: next, prices }));
        }}
        prices={prices}
        selected={book.stageId}
        stages={stages}
        suggested={props.suggested}
        taken={props.taken}
        trigger={
          <button className={styles.name} type="button">
            <strong className={motion.value} key={name} title={name}>
              {name}
            </strong>
            <ChevronsUpDown aria-hidden="true" className="size-4" />
          </button>
        }
      />
    </Cell>
  );
}

/** A problem of the books, reachable by the focus when someone tries to move on. */
export function BookIssue({ children }: { children: string }): ReactElement {
  return (
    <p aria-invalid="true" className={`${styles.issue} ${motion.enter}`} role="alert" tabIndex={-1}>
      {children}
    </p>
  );
}

function BookRemarks({ issue, notice }: { issue: string; notice: string }): ReactElement | null {
  if (issue) return <BookIssue>{issue}</BookIssue>;
  if (!notice) return null;
  return (
    <p className={styles.notice} role="status">
      {notice}
    </p>
  );
}

/** One book in one line. Its dates fold under it and open by themselves only on a problem. */
export function BookRow(props: BookRowProps): ReactElement {
  const { book, prices, methods, period, attempted, open, onChange } = props;
  const plan = useId();
  const name = props.stages.find((item) => item.id === book.stageId)?.name ?? copyPt.book;
  const view = bookView(book, { prices, period, methods });
  const issue = view.issue || (attempted ? view.pending : "");
  const unexplained = reasonMissing(book.acquisition);
  const cell = { book, name, onChange };
  return (
    <li
      className={`${styles.book} ${motion.enter}`}
      data-book={book.stageId}
      data-open={open || undefined}
    >
      <div className={styles.line}>
        <NameCell {...props} name={name} />
        <PriceCell {...cell} view={view} />
        <ScholarshipCell {...cell} />
        <CountCell {...cell} count={view.lines.length} />
        <DueSummary
          invalid={Boolean(issue) && !unexplained}
          methods={methods}
          name={name}
          onToggle={props.onToggle}
          open={open}
          plan={plan}
          view={view}
        />
        <div className={styles.remove}>
          <Button
            aria-label={formatMessage(copyPt.formatRemoveFromTheContract, name)}
            onClick={props.onRemove}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      </div>
      <ScholarshipReason {...cell} invalid={attempted && unexplained} />
      <BookRemarks issue={issue} notice={view.notice} />
      <div className={motion.expand} data-open={open} id={plan}>
        <div>
          <div className={styles.plan}>
            <Installments book={book} methods={methods} onChange={onChange} view={view} />
          </div>
        </div>
      </div>
    </li>
  );
}
