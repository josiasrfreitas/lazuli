"use client";
import { useState, type ReactElement } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { RemovePlannedBookDialog } from "../profile/remove-planned-book-dialog";
import { Line } from "./panel";
import { useLedger } from "./store";
import styles from "./panel.module.css";

const FRESH_MS = 30_000;
type Books = RouterOutputs["finance"]["studentBooks"];
type Group = Books["groups"][number];

const situationOf = ({ inUse, rows }: Group): string =>
  [
    inUse ? copyPt.ledgerBookInUse : null,
    rows.length === 0 ? copyPt.fullScholarship.toLowerCase() : null,
  ]
    .filter(Boolean)
    .join(", ");

/**
 * What the list of charges cannot tell of the contract's books: the one in use, the one that a
 * scholarship covers and the one that was agreed and never charged.
 */
export function ContractBooks({
  contractId,
  loose,
}: {
  contractId: string | null;
  /** Also the ones sold outside any contract, which belong with the enrollment in course. */
  loose: boolean;
}): ReactElement | null {
  const { studentId } = useLedger();
  const { data } = trpc.finance.studentBooks.useQuery({ studentId }, { staleTime: FRESH_MS });
  const [removing, setRemoving] = useState<Books["planned"][number] | null>(null);
  if (!data) return null;
  const groups = data.groups.filter(
    (row) => (row.contractId ? row.contractId === contractId : loose) && situationOf(row),
  );
  const planned = data.planned.filter((row) => row.contractId === contractId);
  if (groups.length + planned.length === 0) return null;
  return (
    <section className={`${styles.part} ${styles.books}`}>
      <h3>{copyPt.books}</h3>
      {groups.map((row) => (
        <Line key={row.orderId} label={row.name ?? copyPt.educationalMaterial}>
          {situationOf(row)}
        </Line>
      ))}
      {planned.map((book) => {
        const name = book.name ?? copyPt.bookToSet;
        return (
          <Line key={book.semester} label={name}>
            {copyPt.ledgerBookNotCharged}{" "}
            <button
              aria-label={formatMessage(copyPt.formatRemovePlannedBookNamed, name)}
              className={`${styles.link} ${styles.whole}`}
              onClick={() => setRemoving(book)}
              type="button"
            >
              {copyPt.restructureRemove}
            </button>
          </Line>
        );
      })}
      {removing ? (
        <RemovePlannedBookDialog book={removing} onClose={() => setRemoving(null)} />
      ) : null}
    </section>
  );
}
