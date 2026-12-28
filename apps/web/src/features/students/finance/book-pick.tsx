"use client";
import type { ReactElement } from "react";
import { Field, Label, SearchSelect } from "@lazuli/ui";
import copyPt from "../../../i18n/pt";
import type { BookChoice, Books } from "./books";
import inputs from "./inputs.module.css";
import styles from "./panel.module.css";

function hintOf(
  books: Books,
  { stageId, name, told }: BookChoice & { told: boolean },
): string | null {
  if (stageId) return !told && books.owns(stageId) ? copyPt.ledgerBookOwnedHint : null;
  return name && !books.loading ? copyPt.ledgerBookOutside : null;
}

function BookLabel({ bare }: { bare: boolean }): ReactElement {
  if (bare) return <Label className="sr-only">{copyPt.ledgerWhichBook}</Label>;
  return <Label render={<label className={inputs.label} />}>{copyPt.ledgerWhichBook}</Label>;
}

/** Finds a book of the catalog; a name that is not there stays as it was typed. */
export function BookPick({
  books,
  value: { stageId, name },
  onChange,
  bare = false,
  told = false,
}: {
  books: Books;
  value: BookChoice;
  onChange: (choice: BookChoice) => void;
  /** Without the label and the hint, for a line that already says what it is. */
  bare?: boolean;
  /** The panel itself says that the student already has it. */
  told?: boolean;
}): ReactElement {
  const hint = hintOf(books, { stageId, name, told });
  const { find: search } = books;
  const found = search(name);
  return (
    <div className={inputs.field} data-wide={bare ? undefined : true}>
      <Field name="ledger-book" render={<div className={inputs.search} />}>
        <BookLabel bare={bare} />
        <SearchSelect
          emptyMessage={copyPt.ledgerBookOutside}
          loading={books.loading}
          name="ledger-book"
          onClear={() => onChange({ stageId: null, name: "" })}
          onQueryChange={(text) => onChange({ stageId: null, name: text })}
          onSelect={(book) => onChange({ stageId: book.id, name: book.label })}
          openOnFocus
          options={found}
          placeholder={copyPt.searchByBookCodeOrTrack}
          query={name}
          value={stageId ? { id: stageId, label: books.nameOf(stageId) ?? name } : null}
        />
      </Field>
      {books.failed ? (
        <small className={inputs.hint}>
          {copyPt.failedToLoadBooks}{" "}
          <button className={styles.link} onClick={books.retry} type="button">
            {copyPt.tryAgain}
          </button>
        </small>
      ) : null}
      {hint && !books.failed ? <small className={inputs.hint}>{hint}</small> : null}
    </div>
  );
}
