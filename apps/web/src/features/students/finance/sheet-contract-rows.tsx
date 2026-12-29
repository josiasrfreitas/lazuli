"use client";
import type { ReactElement, ReactNode } from "react";
import { Check, Trash2 } from "lucide-react";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { byDate, hasReceipt, receivedOf, type Charge } from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { DateBox, Money } from "./inputs";
import { AddLine } from "./sheet-extras";
import { isLocked } from "./sheet-fix";
import { LineHead, Overdue, type Change } from "./sheet-line";
import { followingRows, namesIn } from "./sheet-price";
import { WentAlong, useRedate } from "./sheet-rows";
import {
  addedInstallment,
  extrasIn,
  patched,
  removed,
  tuitionIn,
  type SheetState,
} from "./sheet-state";
import { chargeLabel, nameOf, plural } from "./texts";
import styles from "./sheet-rows.module.css";

type Props = { state: SheetState; setState: Change };

/** Every installment of the contract: what is a fact is read, and the rest is written here. */
export function ContractRows({ state, setState }: Props): ReactElement {
  const { offer, redate } = useRedate(state, setState);
  const rows = byDate(state.rows.filter(({ kind }) => kind === "TUITION"));
  const active = tuitionIn(state.rows);
  const place = new Map(active.map(({ id }, index) => [id, index + 1]));
  const kept = rows.filter((row) => isLocked(state, row)).length;
  return (
    <section aria-label={copyPt.installments} className={styles.rows}>
      <div className={styles.past}>
        <p>
          {kept > 0 ? (
            <strong>
              {plural(kept, [copyPt.contractSheetKeptOne, copyPt.contractSheetKeptMany])}{" "}
            </strong>
          ) : null}
          {copyPt.contractSheetOwed}
        </p>
      </div>
      <div className={styles.scroll}>
        <table>
          {rows.length > 0 ? <LineHead first={copyPt.charge} /> : null}
          <tbody>
            {rows.map((row) => {
              const at = place.get(row.id);
              const line = {
                row,
                state,
                name: at ? (
                  <>
                    {state.byTotal ? copyPt.installment : copyPt.tuitionPayment}{" "}
                    {formatMessage(copyPt.formatOf3, at, active.length)}
                  </>
                ) : (
                  nameOf(row, namesIn(state))
                ),
              };
              return isLocked(state, row) ? (
                <Fact key={row.id} {...line} />
              ) : (
                <Open
                  key={row.id}
                  {...line}
                  offer={offer?.id === row.id ? offer : null}
                  onDue={(iso) => redate(row.id, iso)}
                  setState={setState}
                />
              );
            })}
          </tbody>
        </table>
        {state.fix?.chargeable ? (
          <div className={styles.add}>
            <AddLine
              label={state.byTotal ? copyPt.installment : copyPt.tuitionPayment}
              onAdd={() => setState((now) => followingRows(addedInstallment(now)))}
            />
          </div>
        ) : null}
      </div>
      <Extras state={state} />
    </section>
  );
}

type Line = { row: Charge; state: SheetState; name: ReactNode };
const isAgreed = (row: Charge): boolean =>
  !hasReceipt(row) && !row.canceled && row.kind === "TUITION";
/** The day and the amount of what came in; two empty cells before that. */
function Came({ row }: { row: Charge }): ReactElement {
  const last = row.receipts.at(-1);
  if (!last)
    return (
      <>
        <td className={styles.happened} />
        <td className={styles.happened} />
      </>
    );
  return (
    <>
      <td className={styles.happened} data-label={copyPt.ledgerCameOn}>
        {date(last.on)}
      </td>
      <td className={styles.happened} data-label={copyPt.received}>
        {money(receivedOf(row))}
      </td>
    </>
  );
}

/** Paid, negotiated or waived: on the same columns, as plain text. */
function Fact({ row, state, name }: Line): ReactElement {
  const paid = hasReceipt(row);
  return (
    <tr data-canceled={row.canceled || undefined} data-fact data-line-of="tuition">
      <td />
      <td className={styles.named}>
        {name}
        {row.canceled ? <small> {copyPt.ledgerCanceledSmall}</small> : null}
        {isAgreed(row) ? <small> {copyPt.restructureShiftNegotiated}</small> : null}
        <Overdue row={row} today={state.today} />
      </td>
      <td>{date(row.due)}</td>
      <td data-amount>{money(row.cents)}</td>
      <Came row={row} />
      <td className={styles.tick} data-label={paid ? copyPt.paidFeminine : undefined}>
        {paid ? <Check aria-label={copyPt.paidFeminine} role="img" /> : null}
      </td>
      <td />
    </tr>
  );
}

type Offer = { count: number; onAlone: () => void };
function Open({
  row,
  state,
  setState,
  name,
  offer,
  onDue,
}: Line & {
  setState: Change;
  /** The ones after it that came along with another date. */
  offer: Offer | null;
  onDue: (iso: string) => void;
}): ReactElement {
  const label = chargeLabel(row, namesIn(state));
  return (
    <>
      <tr data-line-of="tuition">
        <td />
        <td className={styles.named}>
          {name}
          <Overdue row={row} today={state.today} />
        </td>
        <td>
          <DateBox
            bare
            label={formatMessage(copyPt.ledgerDueOf, label)}
            onCommit={onDue}
            value={row.due}
          />
        </td>
        <td data-amount data-open={row.cents === 0 || undefined}>
          <Money
            {...(row.cents === 0 && { placeholder: copyPt.ledgerNoAmount })}
            label={formatMessage(copyPt.ledgerAmountOf, label)}
            onChange={(cents) =>
              setState((now) => followingRows(patched(now, { id: row.id, cents: cents ?? 0 })))
            }
            value={row.cents || null}
          />
        </td>
        <td className={styles.happened} />
        <td className={styles.happened} />
        <td className={styles.tick} />
        <td>
          <button
            aria-label={formatMessage(copyPt.formatDelete, label)}
            className={styles.remove}
            onClick={() => setState((now) => followingRows(removed(now, row.id)))}
            type="button"
          >
            <Trash2 aria-hidden="true" />
          </button>
        </td>
      </tr>
      {offer ? <WentAlong count={offer.count} onAlone={offer.onAlone} /> : null}
    </>
  );
}

/** They are of the enrollment, not of the contract: counted here, and changed one by one. */
function Extras({ state }: Pick<Props, "state">): ReactElement | null {
  const rows = extrasIn(state.rows).filter(({ canceled }) => !canceled);
  if (rows.length === 0) return null;
  return (
    <div className={styles.extras}>
      <table>
        <LineHead first={copyPt.description} quiet />
        <tbody>
          {rows.map((row) => (
            <Fact key={row.id} name={nameOf(row, namesIn(state))} row={row} state={state} />
          ))}
        </tbody>
      </table>
      <p className={styles.note}>{copyPt.contractSheetExtras}</p>
    </div>
  );
}
