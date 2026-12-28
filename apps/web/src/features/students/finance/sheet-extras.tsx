"use client";
import { useEffect, useRef, type ReactElement, type RefObject } from "react";
import { Button, Input } from "@lazuli/ui";
import { Plus } from "lucide-react";
import type { Charge, LedgerKind } from "@lazuli/domain/student-ledger";
import copyPt from "../../../i18n/pt";
import { BookPick } from "./book-pick";
import { useBooks, type BookChoice, type Books } from "./books";
import { useGoing } from "./going";
import { useDrag, type Drag } from "./sheet-drag";
import { ConfirmResale } from "./sheet-resale";
import { LineCells, LineHead, Overdue, type Change } from "./sheet-line";
import {
  addedExtra,
  extrasIn,
  patched,
  rearranged,
  removed,
  withBook,
  withPrice,
  type SheetState,
} from "./sheet-state";
import { namesIn } from "./sheet-price";
import { KIND_LABEL, chargeLabel, nameOf } from "./texts";
import styles from "./sheet-rows.module.css";

type Props = {
  state: SheetState;
  setState: Change;
  fixing: boolean;
  renewing: boolean;
  contractId: string | null;
  /** Lines that already existed: their book is a sale, no longer a choice. */
  known: ReadonlySet<string>;
};

type Chosen = { id: string; choice: BookChoice };

/** Takes the person to what is empty in a line; to its amount when nothing is. */
export function focusLine(list: HTMLElement | null, id: string): void {
  const fields = [
    ...(list?.querySelectorAll<HTMLInputElement>(
      `[data-line="${id}"] input:not([type=checkbox])`,
    ) ?? []),
  ];
  const asked = fields.filter((field) => !field.disabled && !field.dataset["optional"]);
  (asked.find(({ value }) => !value) ?? asked.at(-1))?.focus();
}

/** Books, fee and anything else that is not tuition: as many as wanted, one line each. */
export function ExtraRows(props: Props): ReactElement {
  const { state, setState, renewing, contractId } = props;
  const books = useBooks(true);
  const { stageId } = useGoing(state, renewing);
  const list = useRef<HTMLDivElement>(null);
  const next = useNextField(list, state);
  const rows = extrasIn(state.rows);
  const drag = useDrag((move) => setState((now) => rearranged(now, move)));
  const choose = (now: SheetState, { id, choice }: Chosen): SheetState =>
    withBook(now, {
      id,
      choice,
      price: choice.stageId ? books.priceOf(choice.stageId, contractId) : null,
    });
  const add = (kind: LedgerKind): void => {
    next.current = { id: null, amount: false };
    setState((now) => {
      const added = addedExtra(now, kind);
      const wanted =
        kind === "MATERIAL" ? nextBook(now, { books, next: renewing ? stageId : null }) : null;
      const id = added.rows.at(-1)?.id;
      return id && wanted ? choose(added, { id, choice: wanted }) : added;
    });
  };
  const hasFee = rows.some(({ kind, canceled }) => kind === "ENROLLMENT_FEE" && !canceled);
  return (
    <div className={styles.extras} ref={list}>
      {rows.length > 0 ? (
        <table>
          <LineHead first={copyPt.description} quiet />
          <tbody>
            {rows.map((row, index) => (
              <ExtraRow
                key={row.id}
                {...props}
                books={books}
                drag={drag}
                index={index}
                onBook={(choice) => {
                  if (choice.stageId) next.current = { id: row.id, amount: true };
                  setState((now) => choose(now, { id: row.id, choice }));
                }}
                row={row}
              />
            ))}
          </tbody>
        </table>
      ) : null}
      <div className={styles.add}>
        <AddLine label={copyPt.addBook} onAdd={() => add("MATERIAL")} />
        {hasFee ? null : (
          <AddLine label={copyPt.ledgerAddFeeLine} onAdd={() => add("ENROLLMENT_FEE")} />
        )}
        <AddLine label={copyPt.chargeAdHoc} onAdd={() => add("OTHER")} />
      </div>
    </div>
  );
}

export function AddLine({ label, onAdd }: { label: string; onAdd: () => void }): ReactElement {
  return (
    <Button onClick={onAdd} size="sm" type="button" variant="ghost">
      <Plus aria-hidden="true" /> {label}
    </Button>
  );
}

/** The book the student needs next, unless they have it or it is already on the sheet. */
function nextBook(
  state: SheetState,
  { books, next }: { books: Books; next: string | null },
): BookChoice | null {
  const stageId = next ?? books.suggested;
  if (!stageId || books.owns(stageId) || Object.values(state.books).includes(stageId)) return null;
  const name = books.nameOf(stageId);
  return name ? { stageId, name } : null;
}

/** Where the person goes on writing: a line just added, or the amount of a book just chosen. */
type Next = { id: string | null; amount: boolean };
function useNextField(
  list: RefObject<HTMLDivElement | null>,
  { rows }: SheetState,
): RefObject<Next | null> {
  const next = useRef<Next | null>(null);
  useEffect(() => {
    if (!next.current) return;
    const { id, amount } = next.current;
    next.current = null;
    const line = id ?? rows.at(-1)?.id;
    if (!line) return;
    if (amount) amountOf(list.current, line)?.focus();
    else {
      focusLine(list.current, line);
      list.current?.querySelector(`.${styles.add}`)?.scrollIntoView({ block: "nearest" });
    }
  });
  return next;
}
function amountOf(list: HTMLElement | null, id: string): HTMLInputElement | null {
  return list?.querySelector(`[data-line="${id}"] [data-amount] input`) ?? null;
}

type Named = Pick<Props, "state" | "setState" | "known"> & {
  row: Charge;
  books: Books;
  onBook: (choice: BookChoice) => void;
};
/** The book chosen or already sold, or what the charge is about. */
function ExtraName({ row, books, onBook, state, setState, known }: Named): ReactElement | string {
  if (row.kind === "MATERIAL")
    return known.has(row.id) ? (
      nameOf(row, namesIn(state))
    ) : (
      <BookPick
        bare
        books={books}
        onChange={onBook}
        value={{ stageId: state.books[row.id] ?? null, name: row.description }}
      />
    );
  return (
    <Input
      aria-label={copyPt.description}
      data-optional
      onChange={(event) => {
        const description = event.target.value;
        setState((now) => patched(now, { id: row.id, description }));
      }}
      placeholder={KIND_LABEL[row.kind]}
      size="sm"
      value={row.description}
    />
  );
}

/** A book that goes out for nothing says why, under its line. */
function WhyFree({
  id,
  state,
  setState,
}: Pick<Props, "state" | "setState"> & { id: string }): ReactElement {
  return (
    <tr className={styles.why} data-line={id}>
      <td />
      <td colSpan={7}>
        <Input
          aria-label={copyPt.ledgerFreeBookReason}
          onChange={(event) => {
            const why = event.target.value;
            setState((now) => ({ ...now, gifts: { ...now.gifts, [id]: why } }));
          }}
          placeholder={copyPt.ledgerFreeBookReason}
          size="sm"
          value={state.gifts[id]}
        />
      </td>
    </tr>
  );
}

function ExtraRow({
  row,
  books,
  onBook,
  drag,
  index,
  state,
  setState,
  fixing,
  known,
}: Props & Named & { drag: Drag; index: number }): ReactElement {
  const free = row.id in state.gifts;
  return (
    <>
      <tr data-canceled={row.canceled || undefined} data-line={row.id} {...drag.row(row.id, index)}>
        <td>{drag.grip({ id: row.id, index, name: chargeLabel(row, namesIn(state)) })}</td>
        <td className={styles.named}>
          <ExtraName {...{ books, known, onBook, row, setState, state }} />
          {row.canceled ? <small> {copyPt.ledgerCanceledSmall}</small> : null}
          <Overdue row={row} today={state.today} />
        </td>
        <LineCells
          free={free}
          open={!free && !row.canceled && row.cents === 0}
          onAmount={(cents) => setState((now) => withPrice(now, { id: row.id, cents }))}
          onDue={(due) => {
            if (due) setState((now) => patched(now, { id: row.id, due }));
          }}
          onRemove={() => setState((now) => removed(now, { id: row.id, fixing }))}
          row={row}
          setState={setState}
          state={state}
        />
      </tr>
      {known.has(row.id) ? null : <ConfirmResale id={row.id} setState={setState} state={state} />}
      {free ? <WhyFree id={row.id} setState={setState} state={state} /> : null}
    </>
  );
}
