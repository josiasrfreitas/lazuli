"use client";
import type { ReactElement } from "react";
import { BookOpen, Plus, Trash2 } from "lucide-react";
import { Badge, Button } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import motion from "~/features/catalog-blocks/motion.module.css";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import styles from "./uncharged-books.module.css";

export type StudentBooks = RouterOutputs["finance"]["studentBooks"];
export type BookGroup = StudentBooks["groups"][number];
export type PlannedBook = StudentBooks["planned"][number];

/** What the table of charges cannot show: books agreed and not charged, or given in full. */
export function UnchargedBooks({
  books,
  terms,
  onCharge,
  onRemovePlanned,
}: {
  books: StudentBooks;
  /** Which contract each book belongs to, while the list spans contracts. */
  terms: ReadonlyMap<string, string> | null;
  onCharge: (book: PlannedBook) => void;
  onRemovePlanned: (book: PlannedBook) => void;
}): ReactElement | null {
  const free = books.groups.filter((group) => group.rows.length === 0);
  if (free.length + books.planned.length === 0) return null;
  return (
    <ul className={`${styles.books} ${motion.stagger}`}>
      {books.planned.map((book) => (
        <Planned
          key={`${book.contractId}-${book.semester}`}
          book={book}
          term={terms?.get(book.contractId)}
          onCharge={onCharge}
          onRemove={onRemovePlanned}
        />
      ))}
      {free.map((group) => (
        <FreeBook key={group.orderId} group={group} term={terms?.get(group.orderId)} />
      ))}
    </ul>
  );
}

function FreeBook({ group, term }: { group: BookGroup; term: string | undefined }): ReactElement {
  return (
    <li className={styles.book}>
      <div className={styles.bookRow}>
        <div className={styles.bookFacts}>
          <BookOpen aria-hidden="true" className={styles.bookIcon} />
          <span className={styles.bookName}>
            <strong>{group.name ?? copyPt.educationalMaterial}</strong>
            <small>
              {[
                copyPt.noCharge,
                group.soldOn && formatDateOnlyBR(group.soldOn),
                group.inUse && copyPt.bookInUse,
                term,
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
          </span>
          <span className={styles.bookPaid} />
          <span className={styles.bookNext}>
            <Badge variant="neutral">{copyPt.fullScholarship}</Badge>
          </span>
        </div>
      </div>
    </li>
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
