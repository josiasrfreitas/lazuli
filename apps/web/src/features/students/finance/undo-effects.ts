import {
  accountOf,
  flipChange,
  owedToday,
  receivedOf,
  rewindTo,
  sameFacts,
  termsMovedSince,
  type Charge,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import type { StudentLedger } from "@lazuli/validators";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { nameOf } from "./texts";
import type { Ledger } from "./use-ledger-saving";

type Change = StudentLedger["changes"][number];
const total = ({ charges }: Pick<LedgerFacts, "charges">): number =>
  charges.reduce((sum, charge) => sum + receivedOf(charge), 0);
const gain = (before: Charge, after: Charge): number => receivedOf(after) - receivedOf(before);

/** The charges that come back worth something else, since the terms of the contract are others. */
function underTermsNow(
  { ledger, after }: { ledger: Ledger; after: Ledger },
  { changes, today }: { changes: readonly Change[]; today: string },
): string | null {
  const stored = new Map<string, Charge | null>();
  // The oldest one says how each charge was.
  for (const { charges, undone } of changes.toReversed())
    for (const row of charges) stored.set(row.id, undone ? row.after : row.before);
  const hasMoved = ({ enrollmentId }: Charge): boolean =>
    changes.some((change) => termsMovedSince(ledger, { change, enrollmentId: enrollmentId ?? "" }));
  const rows = after.charges.filter((row) => {
    const was = stored.get(row.id);
    if (!was || row.canceled || owedToday(accountOf(after, row), today) <= 0) return false;
    return !sameFacts(was, row) || hasMoved(row);
  });
  return (
    rows
      .map((row) =>
        formatMessage(
          copyPt.ledgerBackUnderTerms,
          nameOf(row, after),
          date(row.due),
          money(owedToday(accountOf(after, row), today)),
        ),
      )
      .join(" ") || null
  );
}

/** What going back does to the money received of each student, before anybody presses anything. */
export function undoEffects(
  ledger: Ledger,
  {
    change,
    since,
    studentName,
    today,
  }: { change: Change; since: boolean; studentName: string; today: string },
): { words: string | null; reachesOthers: boolean; terms: string | null } {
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
  return {
    terms: underTermsNow({ ledger, after }, { changes, today }),
    words:
      moved
        .map(({ name, cents }) =>
          formatMessage(
            cents < 0 ? copyPt.ledgerLosesMoney : copyPt.ledgerGainsMoney,
            name,
            money(Math.abs(cents)),
          ),
        )
        .join("; ") || null,
    reachesOthers: byStudent.size > 0,
  };
}
