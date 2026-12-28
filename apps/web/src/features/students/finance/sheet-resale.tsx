"use client";
import type { ReactElement } from "react";
import { Checkbox } from "@lazuli/ui";
import { formatDateOnlyBR as date } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { Change } from "./sheet-line";
import type { SheetState } from "./sheet-state";
import { useLedger } from "./store";
import type { Ledger } from "./use-ledger-saving";
import styles from "./sheet-rows.module.css";
import panel from "./panel.module.css";

type Sales = Ledger["details"]["soldBooks"];
/** The sales the student already has of the book in this line. */
const salesOf = ({ books }: SheetState, { id, sold }: { id: string; sold: Sales }): Sales =>
  sold.filter(({ stageId }) => stageId === books[id]);
const isConfirmed = ({ again, books }: SheetState, id: string): boolean =>
  again[id] !== undefined && again[id] === books[id];

/** The sales seen and confirmed for a line, as the server asks for them. */
export const confirmedSales = (
  state: SheetState,
  { id, sold }: { id: string; sold: Sales },
): string[] =>
  isConfirmed(state, id) ? salesOf(state, { id, sold }).map(({ orderId }) => orderId) : [];

/** A book that cannot be sold as it is written: on two lines, or one more nobody confirmed. */
export function resaleLacks(
  state: SheetState,
  sold: Sales,
): { missing: string; line: string } | null {
  const seen = new Set<string>();
  for (const { id, description } of state.rows) {
    const stageId = state.books[id];
    if (!stageId) continue;
    const words = (text: string): { missing: string; line: string } => ({
      missing: formatMessage(text, description),
      line: id,
    });
    // One save sells each book once: the second line would be refused over the first.
    if (seen.has(stageId)) return words(copyPt.ledgerBookTwice);
    seen.add(stageId);
    if (salesOf(state, { id, sold }).length > 0 && !isConfirmed(state, id))
      return words(copyPt.ledgerBookConfirm);
  }
  return null;
}

/** Under its line, a book the student already has asks whether this is one more. */
export function ConfirmResale({
  id,
  state,
  setState,
}: {
  id: string;
  state: SheetState;
  setState: Change;
}): ReactElement | null {
  const { soldBooks } = useLedger().details;
  const [last] = salesOf(state, { id, sold: soldBooks });
  if (!last) return null;
  return (
    <tr className={styles.why}>
      <td />
      <td colSpan={7}>
        <label className={panel.check}>
          <Checkbox
            checked={isConfirmed(state, id)}
            onCheckedChange={(on) =>
              setState((now) => {
                const { [id]: _was, ...again } = now.again;
                const stageId = now.books[id];
                return { ...now, again: on && stageId ? { ...again, [id]: stageId } : again };
              })
            }
          />
          <span>
            {formatMessage(copyPt.ledgerBookAnother, date(last.on))} {copyPt.ledgerSellAgain}
          </span>
        </label>
      </td>
    </tr>
  );
}
