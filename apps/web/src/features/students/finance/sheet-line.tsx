"use client";
import type { ReactElement, ReactNode } from "react";
import { Checkbox } from "@lazuli/ui";
import { Trash2 } from "lucide-react";
import { formatBRLFromCents as money } from "~/lib/format";
import {
  hasReceipt,
  lastOnTime,
  receivedOf,
  type Charge,
  type Receipt,
} from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { DateBox, Money } from "./inputs";
import { namesIn } from "./sheet-price";
import { leftOf, onDueReceipt, patched, type SheetState } from "./sheet-state";
import { chargeLabel } from "./texts";
import styles from "./sheet-rows.module.css";

export type Change = (change: (now: SheetState) => SheetState) => void;

/** The same columns in both lists, so an amount of a book sits under an amount of tuition. */
export function LineHead({
  first,
  quiet = false,
}: {
  first: string;
  quiet?: boolean;
}): ReactElement {
  return (
    <thead className={quiet ? styles.unseen : undefined}>
      <tr>
        <th aria-label={copyPt.order} className={styles.grips} />
        <th>{first}</th>
        <th className={styles.day}>{copyPt.dueDate}</th>
        <th className={styles.sum}>{copyPt.amount}</th>
        <th className={styles.happened}>
          <span>{copyPt.ledgerCameOn}</span>
        </th>
        <th className={styles.happened}>
          <span>{copyPt.received}</span>
        </th>
        <th className={styles.tick}>{copyPt.paidFeminine}</th>
        <th aria-label={copyPt.delete} className={styles.bin} />
      </tr>
    </thead>
  );
}

/** Overdue with nothing received, said beside the name: it takes no column of its own. */
export function Overdue({ row, today }: { row: Charge; today: string }): ReactElement | null {
  const late = !hasReceipt(row) && !row.canceled && row.cents > 0 && lastOnTime(row.due) < today;
  return late ? <small className={styles.late}>{copyPt.ledgerDueUnpaid}</small> : null;
}

/** When, how much, and what came in. Only what comes before it changes from line to line. */
export function LineCells({
  row,
  state,
  setState,
  onDue,
  onAmount,
  onRemove,
  free = false,
  open = false,
}: {
  row: Charge;
  state: SheetState;
  setState: Change;
  onDue: (iso: string) => void;
  onAmount: (cents: number | null) => void;
  onRemove: () => void;
  /** Nothing to receive. */
  free?: boolean;
  /** Still without its amount, which it needs. */
  open?: boolean;
}): ReactElement {
  const name = chargeLabel(row, namesIn(state));
  return (
    <>
      <td>
        <DateBox
          bare
          label={formatMessage(copyPt.ledgerDueOf, name)}
          onCommit={onDue}
          value={row.due}
        />
      </td>
      <td data-amount data-open={open || undefined}>
        <Money
          {...(open ? { placeholder: copyPt.ledgerNoAmount } : {})}
          label={formatMessage(copyPt.ledgerAmountOf, name)}
          onChange={onAmount}
          value={free ? 0 : row.cents || null}
        />
      </td>
      <CameIn name={name} row={row} setState={setState} state={state} />
      <td
        className={styles.tick}
        data-label={
          hasReceipt(row) && leftOf(row, state) > 0 ? copyPt.partial : copyPt.paidFeminine
        }
      >
        <Checkbox
          aria-label={formatMessage(copyPt.ledgerPaidMark, name)}
          checked={hasReceipt(row)}
          disabled={free}
          onCheckedChange={(on) =>
            setState((now) =>
              patched(now, {
                id: row.id,
                receipts: on ? [onDueReceipt(row, now)] : [],
                settled: null,
              }),
            )
          }
        />
      </td>
      <td>
        <button
          aria-label={formatMessage(copyPt.formatDelete, name)}
          className={styles.remove}
          onClick={onRemove}
          type="button"
        >
          <Trash2 aria-hidden="true" />
        </button>
      </td>
    </>
  );
}

function Happened({ label, children }: { label: string; children?: ReactNode }): ReactElement {
  return (
    <td className={styles.happened} data-label={children ? label : undefined}>
      {children}
    </td>
  );
}

/** What happened, on the same line as what was agreed. */
function CameIn({
  row,
  name,
  state,
  setState,
}: {
  row: Charge;
  name: string;
  state: SheetState;
  setState: Change;
}): ReactElement {
  const last = row.receipts.at(-1);
  if (!last)
    return (
      <>
        <Happened label={copyPt.ledgerCameOn} />
        <Happened label={copyPt.received} />
      </>
    );
  // The last receipt is the one written here; earlier parts keep what they were.
  const received = receivedOf(row);
  const left = leftOf(row, state);
  const change = (patch: Partial<Receipt>): void =>
    setState((now) =>
      patched(now, {
        id: row.id,
        receipts: [...row.receipts.slice(0, -1), { ...last, ...patch }],
        settled: null,
      }),
    );
  return (
    <>
      <Happened label={copyPt.ledgerCameOn}>
        <DateBox
          bare
          label={formatMessage(copyPt.ledgerCameOnOf, name)}
          near={row.due}
          onCommit={(on) => change({ on: on || row.due })}
          value={last.on}
        />
      </Happened>
      <Happened label={copyPt.received}>
        <Money
          label={formatMessage(copyPt.ledgerReceivedOf, name)}
          onChange={(cents) =>
            change({ cents: Math.max(0, (cents ?? 0) - (received - last.cents)) })
          }
          value={received || null}
        />
        {left > 0 ? (
          <small className={styles.left}>
            {formatMessage(copyPt.formatPayTotalMissing, money(left))}
          </small>
        ) : null}
      </Happened>
    </>
  );
}
