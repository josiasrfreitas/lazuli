"use client";
import {
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import { Button } from "@lazuli/ui";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { byDate, hasReceipt, monthOf, receivedOf, yearOf } from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Pick } from "./inputs";
import { AddLine } from "./sheet-extras";
import { useDrag } from "./sheet-drag";
import { LineCells, LineHead, Overdue } from "./sheet-line";
import {
  addedInstallment,
  moved,
  paidUntil,
  patched,
  putBack,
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
  fixing: boolean;
  /** The other list: books, fee and loose charges. */
  children: ReactNode;
};
/** The last date that took others along, with the way back to moving only that one. */
type Trail = { id: string; count: number; alone: SheetState; together: SheetState };

export function SheetRows({ state, setState, fixing, children }: Props): ReactElement {
  const [trail, setTrail] = useState<Trail | null>(null);
  const drag = useDrag((id, to) => setState((now) => reordered(now, id, to)));
  const list = useRef<HTMLDivElement>(null);
  const seen = useSeen(list);
  const rows = byDate(state.rows.filter(({ kind }) => kind === "TUITION"));
  const tuition = tuitionIn(state.rows);
  const order = new Map(tuition.map(({ id }, index) => [id, index]));
  const past = tuition.filter(({ due }) => due < state.today);
  const paid = past.filter((row) => hasReceipt(row)).length;
  const until = runPaid(past);
  const redate = (id: string, due: string): void => {
    if (!due) return;
    const next = moved(state, id, due, fixing);
    setState(() => next.state);
    setTrail(
      next.count > 0 ? { id, count: next.count, alone: next.alone, together: next.state } : null,
    );
  };
  // Any other edit makes the offer to go back stale.
  const offer = trail && trail.together === state ? trail : null;
  return (
    <section aria-label={copyPt.installments} className={styles.rows}>
      <div className={styles.past} data-on={past.length > 0 || undefined}>
        {past.length > 0 ? (
          <>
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
                  onChange={(next) => setState((now) => paidUntil(now, next, fixing))}
                  options={[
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
                  ].filter(
                    ({ id }, index, all) => all.findIndex((item) => item.id === id) === index,
                  )}
                  value={until}
                />
              </div>
            </div>
          </>
        ) : (
          <p>
            {state.agreed ? (
              <>
                <strong>
                  {tuition.length === 0
                    ? copyPt.noMonthlyPayments
                    : `${plural(tuition.length, [copyPt.blocksInstallment, copyPt.formatInstallments])}.`}
                </strong>{" "}
                {tuition.length === 0 ? null : copyPt.ledgerStartedBefore}
              </>
            ) : (
              copyPt.ledgerNoContractYet
            )}
          </p>
        )}
      </div>
      <div className={styles.scroll} ref={list}>
        <table>
          {rows.length > 0 ? <LineHead first={copyPt.charge} /> : null}
          <tbody>
            {rows.map((row) => {
              const index = order.get(row.id);
              const name = chargeLabel(row);
              return (
                <Row
                  key={row.id}
                  offer={
                    offer?.id === row.id ? (
                      <tr className={styles.offer}>
                        <td />
                        <td colSpan={7}>
                          {plural(offer.count, [
                            copyPt.ledgerWentAlongOne,
                            copyPt.ledgerWentAlongMany,
                          ])}{" "}
                          <button
                            onClick={() => {
                              setState(() => offer.alone);
                              setTrail(null);
                            }}
                            type="button"
                          >
                            {copyPt.ledgerMoveOnlyThis}
                          </button>
                        </td>
                      </tr>
                    ) : null
                  }
                >
                  <tr
                    data-line-of="tuition"
                    data-canceled={row.canceled || undefined}
                    {...(index === undefined ? {} : drag.row(row.id, index))}
                  >
                    <td>{index === undefined ? null : drag.grip(row.id, index, name)}</td>
                    <td>
                      {index === undefined ? (
                        nameOf(row)
                      ) : (
                        <>
                          <span className={styles.what}>{copyPt.tuitionPayment} </span>
                          {formatMessage(copyPt.formatOf3, index + 1, tuition.length)}
                        </>
                      )}
                      {row.description && index !== undefined ? (
                        <small> {row.description}</small>
                      ) : null}
                      {row.canceled ? <small> {copyPt.ledgerCanceledSmall}</small> : null}
                      <Overdue row={row} today={state.today} />
                    </td>
                    <LineCells
                      onAmount={(cents) =>
                        setState((now) => patched(now, row.id, { cents: cents ?? 0 }))
                      }
                      onDue={(iso) => redate(row.id, iso)}
                      onRemove={() => setState((now) => removed(now, row.id, fixing))}
                      row={row}
                      setState={setState}
                      state={state}
                    />
                  </tr>
                </Row>
              );
            })}
          </tbody>
        </table>
        <div className={styles.add}>
          <AddLine
            label={copyPt.tuitionPayment}
            onAdd={() => setState((now) => addedInstallment(now))}
          />
        </div>
        {state.loose.length > 0 ? (
          <div className={styles.loose} role="status">
            <p>
              <strong>
                {plural(state.loose.length, [copyPt.ledgerLooseOne, copyPt.ledgerLooseReceipts])}
              </strong>
            </p>
            {state.loose.map((row) => (
              <div key={row.id}>
                <span>
                  {formatMessage(
                    copyPt.ledgerReceivedOn,
                    money(receivedOf(row)),
                    date(row.receipts.at(-1)?.on),
                  )}
                </span>
                <Button
                  onClick={() => setState((now) => putBack(now, row.id))}
                  size="sm"
                  type="button"
                  variant="link"
                >
                  {formatMessage(copyPt.ledgerPutBack, date(row.due))}
                </Button>
              </div>
            ))}
          </div>
        ) : null}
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
