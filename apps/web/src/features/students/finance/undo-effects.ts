import {
  flipChange,
  receivedOf,
  rewindTo,
  type Charge,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import type { StudentLedger } from "@lazuli/validators";
import { formatBRLFromCents as money } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { Ledger } from "./use-ledger-saving";

type Change = StudentLedger["changes"][number];
const total = ({ charges }: Pick<LedgerFacts, "charges">): number =>
  charges.reduce((sum, charge) => sum + receivedOf(charge), 0);
const gain = (before: Charge, after: Charge): number => receivedOf(after) - receivedOf(before);

/** What going back does to the money received of each student, before anybody presses anything. */
export function undoEffects(
  ledger: Ledger,
  { change, since, studentName }: { change: Change; since: boolean; studentName: string },
): { words: string; reachesOthers: boolean } | null {
  const after = since ? rewindTo(ledger, change.id) : flipChange(ledger, change.id);
  const changes = since
    ? ledger.changes
        .slice(ledger.changes.findIndex(({ id }) => id === change.id))
        .filter(({ undone }) => !undone)
    : [change];
  const byStudent = new Map<string, { name: string; cents: number }>();
  for (const { undone, others } of changes)
    for (const row of others) {
      const was = byStudent.get(row.studentId)?.cents ?? 0;
      const cents = was + (undone ? 1 : -1) * gain(row.before, row.after);
      byStudent.set(row.studentId, { name: row.studentName, cents });
    }
  const rows = [{ name: studentName, cents: total(after) - total(ledger) }, ...byStudent.values()];
  const moved = rows.filter(({ cents }) => cents !== 0);
  if (moved.length === 0) return null;
  return {
    words: moved
      .map(({ name, cents }) =>
        formatMessage(
          cents < 0 ? copyPt.ledgerLosesMoney : copyPt.ledgerGainsMoney,
          name,
          money(Math.abs(cents)),
        ),
      )
      .join("; "),
    reachesOthers: byStudent.size > 0,
  };
}
