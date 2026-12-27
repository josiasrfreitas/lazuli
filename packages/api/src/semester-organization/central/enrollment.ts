import {
  accountOf,
  chargeStatus,
  lastOnTime,
  semesterOf,
  takesMoney,
} from "@lazuli/domain/student-ledger";
import type { LedgerCharge, StudentLedger } from "@lazuli/validators";
import { finance } from "../../finance/index.js";
import { holdsCapability } from "../../trpc/rbac.js";
import type { OrganizationContext } from "../data.js";

/** Where the fee or the book stands, and the day the oldest open charge falls due. */
export type Due = { state: "paid" | "open" | "late" | "canceled"; on: string | null };
type Period = { id: string; start: string; end: string };
export type SemesterEnrollment = {
  semester: string;
  /** The one that reaches the semester; without it, `last` is the one that ended before. */
  current: (Period & { agreed: boolean }) | null;
  last: Period | null;
  fee: Due | null;
  book: Due | null;
};

function dueOf(ledger: StudentLedger, charges: LedgerCharge[]): Due | null {
  if (charges.length === 0) return null;
  const live = charges.filter((charge) => !charge.canceled);
  if (live.length === 0) return { state: "canceled", on: null };
  const open = live
    .filter((charge) => {
      const account = accountOf(ledger, charge);
      return takesMoney(account) && chargeStatus(account, ledger.today) !== "paid";
    })
    .map(({ due }) => due)
    .toSorted()[0];
  if (open === undefined) return { state: "paid", on: null };
  return { state: lastOnTime(open) < ledger.today ? "late" : "open", on: open };
}

/** The student page's own enrollments and charges, seen from one semester. */
export function semesterEnrollment(
  ledger: StudentLedger,
  semester: { start: string; end: string },
): SemesterEnrollment {
  const from = semester.start > ledger.today ? semester.start : ledger.today;
  const reaches = ({ start, end, endedOn }: StudentLedger["enrollments"][number]): boolean =>
    start <= semester.end && end >= from && (endedOn === null || endedOn > from);
  const current = ledger.enrollments.findLast((row) => reaches(row));
  const last = current ? undefined : ledger.enrollments.findLast(({ start }) => start < from);
  const due = (kind: LedgerCharge["kind"]): Due | null =>
    current
      ? dueOf(
          ledger,
          ledger.charges.filter((row) => row.enrollmentId === current.id && row.kind === kind),
        )
      : null;
  return {
    semester: semesterOf(semester.start),
    current: current
      ? { id: current.id, start: current.start, end: current.end, agreed: current.agreed }
      : null,
    last: last ? { id: last.id, start: last.start, end: last.endedOn ?? last.end } : null,
    fee: due("ENROLLMENT_FEE"),
    book: due("MATERIAL"),
  };
}

/** Read for the one person on the screen, never for the whole board. */
export async function readSemesterEnrollment(
  { database, staffUser, now }: OrganizationContext,
  { studentId, semester }: { studentId: string; semester: { start: string; end: string } },
): Promise<SemesterEnrollment | null> {
  if (!holdsCapability(staffUser, "contracts-receivables")) return null;
  const ledger = await finance(database, staffUser.id).studentLedger({ studentId, now });
  return semesterEnrollment(ledger, semester);
}
