"use client";
import { useState, type ReactElement } from "react";
import { Button, Checkbox } from "@lazuli/ui";
import { GripVertical, Plus, Trash2 } from "lucide-react";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import {
  byDate,
  hasReceipt,
  lastOnTime,
  monthOf,
  receivedOf,
  accountOf,
  remainingOf,
  yearOf,
  type Charge,
  type Receipt,
} from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { DateBox, Money, Pick } from "./inputs";
import {
  addedExtra,
  addedInstallment,
  moved,
  onDueReceipt,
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
import styles from "./sheet.module.css";

const MONTH_NAMES = copyPt.ledgerMonthNames.split(" ");
type Props = {
  state: SheetState;
  setState: (change: (now: SheetState) => SheetState) => void;
  fixing: boolean;
};
/** The last date that took others along, with the way back to moving only that one. */
type Trail = { id: string; count: number; alone: SheetState; together: SheetState };

export function SheetRows({ state, setState, fixing }: Props): ReactElement {
  const [trail, setTrail] = useState<Trail | null>(null);
  const [held, setHeld] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const rows = byDate(state.rows);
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
  const drop = (to: number): void => {
    if (held) setState((now) => reordered(now, held, to));
    setHeld(null);
    setOver(null);
  };
  return (
    <section aria-label={copyPt.ledgerInstallments} className={styles.rows}>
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
                    { id: "", label: copyPt.ledgerNone },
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
                  {plural(tuition.length, [
                    copyPt.ledgerInstallmentOne,
                    copyPt.ledgerInstallmentMany,
                  ])}
                  .
                </strong>{" "}
                {copyPt.ledgerStartedBefore}
              </>
            ) : (
              copyPt.ledgerNoContractYet
            )}
          </p>
        )}
      </div>
      <div className={styles.scroll}>
        <table>
          <thead>
            <tr>
              <th aria-label={copyPt.ledgerOrder} />
              <th>{copyPt.ledgerInstallment}</th>
              <th>{copyPt.ledgerDue}</th>
              <th>{copyPt.ledgerAmount}</th>
              <th>{copyPt.ledgerPaid}</th>
              <th className={styles.happened}>{copyPt.ledgerCameOn}</th>
              <th className={styles.happened}>{copyPt.ledgerReceived}</th>
              <th aria-label={copyPt.ledgerRemove} />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const index = order.get(row.id);
              const name = chargeLabel(row);
              const late = !hasReceipt(row) && !row.canceled && lastOnTime(row.due) < state.today;
              const left = remainingOf(accountOf({ charges: state.rows, enrollments: [] }, row));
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
                    data-canceled={row.canceled || undefined}
                    data-held={held === row.id || undefined}
                    data-over={over === row.id && held !== row.id ? true : undefined}
                    onDragOver={(event) => {
                      if (!held || index === undefined) return;
                      event.preventDefault();
                      setOver(row.id);
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      if (index !== undefined) drop(index);
                    }}
                  >
                    <td>
                      {index === undefined ? null : (
                        <button
                          aria-label={formatMessage(copyPt.ledgerMoveRow, name)}
                          className={styles.grip}
                          draggable
                          onDragEnd={() => {
                            setHeld(null);
                            setOver(null);
                          }}
                          onDragStart={(event) => {
                            event.dataTransfer.effectAllowed = "move";
                            event.dataTransfer.setData("text/plain", row.id);
                            const line = event.currentTarget.closest("tr");
                            if (line) event.dataTransfer.setDragImage(line, 12, 16);
                            setHeld(row.id);
                          }}
                          onKeyDown={(event) => {
                            const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
                            if (!step) return;
                            event.preventDefault();
                            setState((now) => reordered(now, row.id, index + step));
                          }}
                          type="button"
                        >
                          <GripVertical aria-hidden="true" />
                        </button>
                      )}
                    </td>
                    <td>
                      {index === undefined
                        ? nameOf(row)
                        : formatMessage(copyPt.formatOf3, index + 1, tuition.length)}
                      {row.description && index !== undefined ? (
                        <small> {row.description}</small>
                      ) : null}
                      {row.canceled ? <small> {copyPt.ledgerCanceledSmall}</small> : null}
                    </td>
                    <td>
                      <DateBox
                        bare
                        label={formatMessage(copyPt.ledgerDueOf, name)}
                        onCommit={(iso) => redate(row.id, iso)}
                        value={row.due}
                      />
                    </td>
                    <td>
                      <Money
                        label={formatMessage(copyPt.ledgerAmountOf, name)}
                        onChange={(cents) =>
                          setState((now) => patched(now, row.id, { cents: cents ?? 0 }))
                        }
                        value={row.cents || null}
                      />
                    </td>
                    <td>
                      <Checkbox
                        aria-label={formatMessage(copyPt.ledgerPaidMark, name)}
                        checked={hasReceipt(row)}
                        onCheckedChange={(on) =>
                          setState((now) =>
                            patched(now, row.id, {
                              receipts: on ? [onDueReceipt(row)] : [],
                              settled: null,
                            }),
                          )
                        }
                      />
                    </td>
                    <Paid late={late} left={left} name={name} row={row} setState={setState} />
                    <td>
                      <button
                        aria-label={formatMessage(copyPt.ledgerRemoveNamed, name)}
                        className={styles.remove}
                        onClick={() => setState((now) => removed(now, row.id, fixing))}
                        type="button"
                      >
                        <Trash2 aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                </Row>
              );
            })}
          </tbody>
        </table>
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
      <div className={styles.add}>
        <Button
          onClick={() => setState((now) => addedInstallment(now))}
          size="sm"
          type="button"
          variant="ghost"
        >
          <Plus aria-hidden="true" /> {copyPt.ledgerTuition}
        </Button>
        <Button
          onClick={() => setState((now) => addedExtra(now, "MATERIAL"))}
          size="sm"
          type="button"
          variant="ghost"
        >
          <Plus aria-hidden="true" /> {copyPt.ledgerBook}
        </Button>
        <Button
          onClick={() => setState((now) => addedExtra(now, "OTHER"))}
          size="sm"
          type="button"
          variant="ghost"
        >
          <Plus aria-hidden="true" /> {copyPt.ledgerLoose}
        </Button>
      </div>
    </section>
  );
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

/** What happened, on the same line as what was agreed. */
function Paid({
  row,
  name,
  late,
  left,
  setState,
}: {
  row: Charge;
  name: string;
  late: boolean;
  left: number;
  setState: Props["setState"];
}): ReactElement {
  const last = row.receipts.at(-1);
  if (!last)
    return (
      <td className={styles.unpaid} colSpan={2} data-late={late || undefined}>
        {late ? copyPt.ledgerDueUnpaid : ""}
      </td>
    );
  // The last receipt is the one written here; earlier parts keep what they were.
  const received = receivedOf(row);
  const change = (patch: Partial<Receipt>): void =>
    setState((now) =>
      patched(now, row.id, {
        receipts: [...row.receipts.slice(0, -1), { ...last, ...patch }],
        settled: null,
      }),
    );
  return (
    <>
      <td className={styles.happened}>
        <DateBox
          bare
          label={formatMessage(copyPt.ledgerCameOnOf, name)}
          near={row.due}
          onCommit={(on) => change({ on: on || row.due })}
          value={last.on}
        />
      </td>
      <td className={styles.happened}>
        <Money
          label={formatMessage(copyPt.ledgerReceivedOf, name)}
          onChange={(cents) =>
            change({ cents: Math.max(0, (cents ?? 0) - (received - last.cents)) })
          }
          value={received || null}
        />
        {left > 0 ? (
          <small className={styles.left}>{formatMessage(copyPt.ledgerMissing, money(left))}</small>
        ) : null}
      </td>
    </>
  );
}
