"use client";
import type { ReactElement } from "react";
import { Field, Label, SearchSelect } from "@lazuli/ui";
import copyPt from "../../../i18n/pt";
import type { BookChoice, Books } from "./books";
import inputs from "./inputs.module.css";
import styles from "./panel.module.css";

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
  let hint: string | null = null;
  if (stageId && !told && books.owns(stageId)) hint = copyPt.ledgerBookOwnedHint;
  else if (!stageId && name && !books.loading) hint = copyPt.ledgerBookOutside;
  return (
    <div className={inputs.field} data-wide={bare ? undefined : true}>
      <Field className={inputs.search} name="ledger-book">
        <Label className={bare ? "sr-only" : inputs.label}>{copyPt.ledgerWhichBook}</Label>
        <SearchSelect
          emptyMessage={copyPt.ledgerBookOutside}
          loading={books.loading}
          name="ledger-book"
          onClear={() => onChange({ stageId: null, name: "" })}
          onQueryChange={(text) => onChange({ stageId: null, name: text })}
          onSelect={(book) => onChange({ stageId: book.id, name: book.label })}
          openOnFocus
          options={books.find(name)}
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
