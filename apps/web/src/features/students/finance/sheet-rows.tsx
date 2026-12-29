"use client";
import {
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import { byDate, hasReceipt, monthOf, yearOf, type Charge } from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Pick } from "./inputs";
import { AddLine } from "./sheet-extras";
import { useDrag, type Drag } from "./sheet-drag";
import { LineCells, LineHead, Overdue } from "./sheet-line";
import { followingRows, namesIn } from "./sheet-price";
import {
  addedInstallment,
  moved,
  paidUntil,
  patched,
  removed,
  reordered,
  runPaid,
  tuitionIn,
  type SheetState,
} from "./sheet-state";
import { chargeLabel, nameOf, plural } from "./texts";
import styles from "./sheet-rows.module.css";

const MONTH_NAMES = copyPt.ledgerMonthNames.split(" ");
type Props = {
  state: SheetState;
  setState: (change: (now: SheetState) => SheetState) => void;
  /** The other list: books, fee and loose charges. */
  children: ReactNode;
};
/** The last date that took others along, with the way back to moving only that one. */
type Trail = { id: string; count: number; alone: SheetState; together: SheetState };

/** Another date for one installment, with the ones after it, and the way back to only that one. */
export function useRedate(
  state: SheetState,
  setState: Props["setState"],
): {
  offer: { id: string; count: number; onAlone: () => void } | null;
  redate: (id: string, due: string) => void;
} {
  const [trail, setTrail] = useState<Trail | null>(null);
  // Any other edit makes the offer to go back stale.
  const live = trail && trail.together === state ? trail : null;
  return {
    offer: live && {
      id: live.id,
      count: live.count,
      onAlone: () => {
        setState(() => live.alone);
        setTrail(null);
      },
    },
    redate: (id, due) => {
      if (!due) return;
      const next = moved(state, { id, due });
      setState(() => next.state);
      setTrail(
        next.count > 0 ? { id, count: next.count, alone: next.alone, together: next.state } : null,
      );
    },
  };
}

export function SheetRows({ state, setState, children }: Props): ReactElement {
  const { offer, redate } = useRedate(state, setState);
  const drag = useDrag((move) => setState((now) => reordered(now, move)));
  const list = useRef<HTMLDivElement>(null);
  const seen = useSeen(list);
  const rows = byDate(state.rows.filter(({ kind }) => kind === "TUITION"));
  const tuition = tuitionIn(state.rows);
  const order = new Map(tuition.map(({ id }, index) => [id, index]));
  return (
    <section aria-label={copyPt.installments} className={styles.rows}>
      <Past setState={setState} state={state} tuition={tuition} />
      <div className={styles.scroll} ref={list}>
        <table>
          {rows.length > 0 ? <LineHead first={copyPt.charge} /> : null}
          <tbody>
            {rows.map((row) => (
              <Row
                key={row.id}
                offer={
                  offer?.id === row.id ? (
                    <WentAlong count={offer.count} onAlone={offer.onAlone} />
                  ) : null
                }
              >
                <TuitionRow
                  count={tuition.length}
                  drag={drag}
                  index={order.get(row.id)}
                  onDue={(iso) => redate(row.id, iso)}
                  row={row}
                  setState={setState}
                  state={state}
                />
              </Row>
            ))}
          </tbody>
        </table>
        <div className={styles.add}>
          <AddLine
            label={state.byTotal ? copyPt.installment : copyPt.tuitionPayment}
            onAdd={() => setState((now) => followingRows(addedInstallment(now)))}
          />
        </div>
      </div>
      {seen ? (
        <p className={styles.seen}>
          {formatMessage(copyPt.ledgerRowsSeen, seen.first, seen.last, rows.length)}
        </p>
      ) : null}
      {children}
    </section>
  );
}

/** What already came due, with one answer for all of it; or how the installments are. */
function Past({
  state,
  setState,
  tuition,
}: Omit<Props, "children"> & { tuition: Charge[] }): ReactElement {
  const past = tuition.filter(({ due }) => due < state.today);
  const paid = past.filter((row) => hasReceipt(row)).length;
  if (past.length === 0)
    return (
      <div className={styles.past}>
        <NothingPast agreed={state.agreed} count={tuition.length} />
      </div>
    );
  const options = [
    { id: "", label: copyPt.none2 },
    ...past.map(({ due }, index) => ({
      id: due,
      label: formatMessage(
        copyPt.ledgerMonthPlace,
        MONTH_NAMES[monthOf(due) - 1],
        yearOf(due),
        index + 1,
        tuition.length,
      ),
    })),
  ];
  return (
    <div className={styles.past} data-on>
      <p>
        <strong>{plural(past.length, [copyPt.ledgerPastOne, copyPt.ledgerPastMany])}</strong>{" "}
        {paid === past.length
          ? copyPt.ledgerAllReceived
          : formatMessage(copyPt.ledgerSomeReceived, paid)}
      </p>
      <div>
        <span>{copyPt.ledgerPaidUntil}</span>
        <div className={styles.until}>
          <Pick
            label={copyPt.ledgerPaidUntil}
            onChange={(next) => setState((now) => paidUntil(now, next))}
            options={options.filter(
              ({ id }, index) => options.findIndex((item) => item.id === id) === index,
            )}
            value={runPaid(past)}
          />
        </div>
      </div>
    </div>
  );
}
function NothingPast({ agreed, count }: { agreed: boolean; count: number }): ReactElement {
  if (!agreed) return <p>{copyPt.ledgerNoContractYet}</p>;
  return (
    <p>
      <strong>
        {count === 0
          ? copyPt.noMonthlyPayments
          : `${plural(count, [copyPt.blocksInstallment, copyPt.formatInstallments])}.`}
      </strong>{" "}
      {count === 0 ? null : copyPt.ledgerStartedBefore}
    </p>
  );
}

/** The way back to moving only the one that was moved. */
export function WentAlong({
  count,
  onAlone,
}: {
  count: number;
  onAlone: () => void;
}): ReactElement {
  return (
    <tr className={styles.offer}>
      <td />
      <td colSpan={7}>
        {plural(count, [copyPt.ledgerWentAlongOne, copyPt.ledgerWentAlongMany])}{" "}
        <button onClick={onAlone} type="button">
          {copyPt.ledgerMoveOnlyThis}
        </button>
      </td>
    </tr>
  );
}

function TuitionRow({
  row,
  index,
  count,
  drag,
  state,
  setState,
  onDue,
}: Omit<Props, "children"> & {
  row: Charge;
  /** Its place among the installments; a canceled one has none. */
  index: number | undefined;
  count: number;
  drag: Drag;
  onDue: (iso: string) => void;
}): ReactElement {
  return (
    <tr
      data-line-of="tuition"
      data-canceled={row.canceled || undefined}
      {...(index === undefined ? {} : drag.row(row.id, index))}
    >
      <td>
        {index === undefined
          ? null
          : drag.grip({ id: row.id, index, name: chargeLabel(row, namesIn(state)) })}
      </td>
      <td>
        {index === undefined ? (
          nameOf(row, namesIn(state))
        ) : (
          <>
            <span className={styles.what} data-enter key={String(state.byTotal)}>
              {state.byTotal ? copyPt.installment : copyPt.tuitionPayment}{" "}
            </span>
            {formatMessage(copyPt.formatOf3, index + 1, count)}
          </>
        )}
        {row.description && index !== undefined ? <small> {row.description}</small> : null}
        {row.canceled ? <small> {copyPt.ledgerCanceledSmall}</small> : null}
        <Overdue row={row} today={state.today} />
      </td>
      <LineCells
        onAmount={(cents) =>
          setState((now) => followingRows(patched(now, { id: row.id, cents: cents ?? 0 })))
        }
        onDue={onDue}
        onRemove={() => setState((now) => followingRows(removed(now, row.id)))}
        row={row}
        setState={setState}
        state={state}
      />
    </tr>
  );
}

type Seen = { first: number; last: number };
/** Which lines are in sight, while the list is longer than its room. */
function useSeen(list: RefObject<HTMLDivElement | null>): Seen | null {
  const [seen, setSeen] = useState<Seen | null>(null);
  useEffect(() => {
    const box = list.current;
    if (!box) return;
    const look = (): void => {
      const { top, bottom } = box.getBoundingClientRect();
      const inside = [...box.querySelectorAll("tbody tr[data-line-of]")]
        .map((row, index) => ({ index, middle: middleOf(row) }))
        .filter(({ middle }) => middle > top + HEAD && middle < bottom);
      const [first, last] = [inside[0], inside.at(-1)];
      const long = box.scrollHeight > box.clientHeight + 1;
      setSeen((now) => {
        if (!long || !first || !last) return null;
        const next = { first: first.index + 1, last: last.index + 1 };
        return now?.first === next.first && now.last === next.last ? now : next;
      });
    };
    look();
    box.addEventListener("scroll", look, { passive: true });
    const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(look);
    sizes?.observe(box);
    if (box.firstElementChild) sizes?.observe(box.firstElementChild);
    return () => {
      box.removeEventListener("scroll", look);
      sizes?.disconnect();
    };
  }, [list]);
  return seen;
}
/** The header of the list, which lies over its first line. */
const HEAD = 24;
function middleOf(row: Element): number {
  const { top, height } = row.getBoundingClientRect();
  return top + height / 2;
}

function Row({
  children,
  offer,
}: {
  children: ReactElement;
  offer: ReactElement | null;
}): ReactElement {
  return (
    <>
      {children}
      {offer}
    </>
  );
}
