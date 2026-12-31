import type { ReactElement } from "react";
import type { LedgerEnrollment, LedgerFacts } from "@lazuli/domain/student-ledger";
import { crossedBy, freeAfter, furthest, lastDayIn } from "@lazuli/domain/registration-dates";
import { formatDateOnlyBR as date } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { editOf } from "./sheet-start";
import { enrollmentFrom, type SheetState } from "./sheet-state";
import { useLedger, useStore, type SheetTarget } from "./store";
import { enrollmentName, type Naming } from "./texts";
import styles from "./sheet.module.css";

type Scope = { state: SheetState; target: SheetTarget };
/** The ones on record as they will be: the current one may end today with this save. */
function others({ enrollments }: LedgerFacts, { state, target }: Scope): LedgerEnrollment[] {
  return enrollments.map((row) =>
    row.id === target.enrollmentId && state.previous === "end" && !row.endedOn
      ? { ...row, endedOn: state.today }
      : row,
  );
}

type Crossing = { row: LedgerEnrollment; words: string };
function crossingIn(ledger: LedgerFacts & Naming, scope: Scope): Crossing | null {
  if (scope.state.known) return null;
  const rows = others(ledger, scope);
  const row = crossedBy({ before: null, after: enrollmentFrom(scope.state) }, rows);
  if (!row) return null;
  const until = untilWords(row, { ledger, pattern: copyPt.ledgerGoesUntil });
  const from = formatMessage(copyPt.ledgerNewFrom, date(freeAfter(row, rows)));
  return { row, words: `${until} ${from}` };
}
const untilWords = (
  row: LedgerEnrollment,
  { ledger, pattern }: { ledger: Naming; pattern: string },
): string => formatMessage(pattern, enrollmentName(row, ledger), date(lastDayIn(row)));

/** Why a new enrollment cannot be on these days: a student has one at a time. */
export const crossingWords = (ledger: LedgerFacts & Naming, scope: Scope): string | null =>
  crossingIn(ledger, scope)?.words ?? null;

/** The enrollment that comes before this one, and the way to change it instead. */
export function PeriodNote({ state, target }: Scope): ReactElement | null {
  const ledger = useLedger();
  const crossing = crossingIn(ledger, { state, target });
  if (crossing)
    return (
      <div className={styles.beside}>
        <p className={styles.quiet} data-wrong>
          {crossing.words}
        </p>
        <EditWay back={target.back} row={crossing.row} />
      </div>
    );
  const last = state.known ? undefined : furthest(others(ledger, { state, target }));
  if (!last || !editOf(last)) return null;
  const pattern = last.agreed ? copyPt.ledgerGoesUntil : copyPt.ledgerGoesUntilWithout;
  return (
    <div className={styles.beside}>
      <p className={styles.quiet}>{untilWords(last, { ledger, pattern })}</p>
      <EditWay back={target.back} row={last} />
    </div>
  );
}

/** What was typed in the new one waits there as a draft. */
function EditWay({
  row,
  back,
}: {
  row: LedgerEnrollment;
  back: string | undefined;
}): ReactElement | null {
  const { openSheet, readDraft, saving } = useStore();
  const edit = editOf(row);
  if (!edit) return null;
  return (
    <button
      className={styles.again}
      disabled={saving}
      onClick={() => {
        readDraft();
        openSheet(back ? { ...edit, back } : edit);
      }}
      type="button"
    >
      {edit.mode === "fix" ? copyPt.editContract : copyPt.ledgerAgreeInstallments}
    </button>
  );
}
