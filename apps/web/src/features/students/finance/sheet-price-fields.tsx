"use client";
import { useState, type ReactElement, type ReactNode } from "react";
import { ArrowLeftRight } from "lucide-react";
import { formatBRLFromCents as money } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Field, Money } from "./inputs";
import { isUneven, keptIn, toMonthly, toTotal, totalOf, withTotal } from "./sheet-price";
import { withAmount, type SheetState } from "./sheet-state";
import styles from "./sheet.module.css";

/** The last change that made the installments equal, with the amounts there were before it. */
type Evened = { before: SheetState; after: SheetState };
export type Evening = {
  /** Writes the next state; amounts typed one by one that it replaces can be brought back. */
  write: (next: SheetState) => void;
  /** Null once anything else changed. */
  back: (() => void) | null;
};
export function useEvening(
  state: SheetState,
  setState: (change: (now: SheetState) => SheetState) => void,
): Evening {
  const [evened, setEvened] = useState<Evened | null>(null);
  const live = evened?.after === state ? evened : null;
  return {
    write: (next) => {
      // While a total is still being typed, the way back is to before its first digit.
      const before = live?.before ?? (isUneven(state) ? state : null);
      setEvened(before && !isUneven(next) ? { before, after: next } : null);
      setState(() => next);
    },
    back:
      live &&
      (() => {
        setEvened(null);
        setState(() => live.before);
      }),
  };
}

/** Its room opens and closes slowly, so what is below never jumps. */
export function Unfolding({ on, children }: { on: boolean; children: ReactNode }): ReactElement {
  return (
    <div className={styles.unfolding} data-on={on || undefined} inert={!on}>
      <div>{children}</div>
    </div>
  );
}

export function EvenedNote({ back }: Pick<Evening, "back">): ReactElement {
  return (
    <div role="status">
      <Unfolding on={back !== null}>
        <p className={`${styles.quiet} ${styles.evened}`}>
          {copyPt.sheetEvened}{" "}
          <button className={styles.again} onClick={back ?? undefined} type="button">
            {copyPt.sheetEvenedBack}
          </button>
        </p>
      </Unfolding>
    </div>
  );
}

/** The monthly amount, or the total of the course, and the small way from one to the other. */
export function PriceField({
  state,
  setState,
  fixing,
  free,
  write,
}: Pick<Evening, "write"> & {
  state: SheetState;
  setState: (change: (now: SheetState) => SheetState) => void;
  fixing: boolean;
  free: boolean;
}): ReactElement {
  const { byTotal } = state;
  /** A total smaller than what already came in stays written, with the reason, and is not used. */
  const [short, setShort] = useState<number | null>(null);
  const charge = (cents: number | null): void => {
    if (!byTotal) {
      setState((now) => withAmount(now, { monthly: cents, fixing }));
      return;
    }
    const next = withTotal(state, { total: cents ?? 0, fixing });
    setShort(next ? null : (cents ?? 0));
    if (next) write(next);
  };
  const label = byTotal ? copyPt.totalValue : copyPt.tuitionPayment;
  const other = byTotal ? copyPt.sheetByMonth : copyPt.sheetByTotal;
  return (
    <div className={styles.price} data-by-total={byTotal || undefined}>
      <Field
        hint={
          short === null
            ? undefined
            : formatMessage(copyPt.sheetTotalShort, money(keptIn(state, { fixing })))
        }
        id="mensalidade"
        label={free ? copyPt.ledgerWholeMonthly : label}
        wrong
      >
        {(id) => (
          <Money
            id={id}
            invalid={short !== null}
            onChange={charge}
            placeholder={money(0)}
            value={short ?? ((byTotal ? totalOf(state) : state.monthly) || null)}
          />
        )}
      </Field>
      {free ? null : (
        <button
          aria-label={other}
          onClick={() => {
            setShort(null);
            write(byTotal ? toMonthly(state, { fixing }) : toTotal(state));
          }}
          title={other}
          type="button"
        >
          <ArrowLeftRight aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
