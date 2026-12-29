import type { ReactElement } from "react";
import type { LedgerEnrollment, LedgerFacts } from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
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
