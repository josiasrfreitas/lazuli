import type { ReactElement } from "react";
import type { LedgerEnrollment, LedgerFacts } from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { agreedBefore } from "./sheet-initial";
import { useLedger, useStore, type SheetTarget } from "./store";
import { enrollmentName } from "./texts";
import styles from "./sheet.module.css";

/** The ones a new enrollment may go on from, the latest first; all of them over, only the last. */
function sourcesIn({ enrollments }: Pick<LedgerFacts, "enrollments">): LedgerEnrollment[] {
  const latest = enrollments.toSorted((one, other) => other.end.localeCompare(one.end));
  const open = latest.filter(({ endedOn }) => !endedOn);
  return open.length > 0 ? open : latest.slice(0, 1);
}

/** What "Nova matrícula" opens: what goes on from the latest one, or an empty one for who has none. */
export function nextSheet(ledger: Pick<LedgerFacts, "enrollments">): SheetTarget {
  const [latest] = sourcesIn(ledger);
  return latest ? { mode: "renew", enrollmentId: latest.id } : { mode: "new", enrollmentId: null };
}

/**
 * Renewing one whose next is already there, waiting for a contract, is agreeing the tuition of
 * that one: another would only begin after it.
 */
export function renewalOf(
  ledger: Pick<LedgerFacts, "enrollments">,
  enrollmentId: string,
): SheetTarget {
  const waits = ledger.enrollments.find(
    (row) => waitsIn(row) && agreedBefore(ledger, row)?.id === enrollmentId,
  );
  return waits ? editOf(waits)! : { mode: "renew", enrollmentId };
}
const waitsIn = ({ agreed, endedOn }: LedgerEnrollment): boolean => !agreed && !endedOn;
/** Where an enrollment on record is changed: in its contract, or by agreeing the one it lacks. */
export function editOf(row: LedgerEnrollment): SheetTarget | null {
  if (waitsIn(row)) return { mode: "new", enrollmentId: row.id, combine: true };
  return row.endedOn || !row.contractId ? null : { mode: "fix", enrollmentId: row.id };
}

/** The other ways to start this same enrollment; what was typed in each one waits there. */
export function StartFrom({ target }: { target: SheetTarget }): ReactElement | null {
  const { openSheet, readDraft, saving } = useStore();
  const ledger = useLedger();
  const { mode, enrollmentId, combine, back } = target;
  if (mode === "fix" || combine) return null;
  const others = sourcesIn(ledger).filter(({ id }) => id !== enrollmentId);
  if (mode === "new" && others.length === 0) return null;
  const go = (next: Pick<SheetTarget, "mode" | "enrollmentId">): void => {
    readDraft();
    openSheet(back ? { ...next, back } : next);
  };
  return (
    <div className={styles.start}>
      {others.map((row) => (
        <button
          className={styles.again}
          disabled={saving}
          key={row.id}
          onClick={() => go({ mode: "renew", enrollmentId: row.id })}
          type="button"
        >
          {formatMessage(copyPt.ledgerStartFrom, enrollmentName(row, ledger))}
        </button>
      ))}
      {mode === "renew" ? (
        <button
          className={styles.again}
          disabled={saving}
          onClick={() => go({ mode: "new", enrollmentId: null })}
          type="button"
        >
          {copyPt.ledgerStartBlank}
        </button>
      ) : null}
    </div>
  );
}
