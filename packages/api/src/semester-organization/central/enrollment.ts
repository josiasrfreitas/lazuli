import {
  accountOf,
  chargeStatus,
  lastOnTime,
  semesterOf,
  takesMoney,
} from "@lazuli/domain/student-ledger";
import { readMaterialCoverage } from "@lazuli/db/material-purchases";
import type { LedgerCharge, StudentLedger } from "@lazuli/validators";
import { finance } from "../../finance/index.js";
import { holdsCapability } from "../../trpc/rbac.js";
import type { OrganizationContext } from "../data.js";

/** Where the fee or the book stands, and the day the oldest open charge falls due. */
export type Due = {
  state: "paid" | "open" | "late" | "canceled";
  on: string | null;
  name?: string;
};
type Period = { id: string; start: string; end: string; semesters: string[] };
export type SemesterEnrollment = {
  semester: string;
  /** The one that reaches the semester; without it, `last` is the one that ended before. */
  current: (Period & { agreed: boolean }) | null;
  last: Period | null;
  fee: Due | null;
  book: Due | null;
  /** The book of the semester's stage was already sold and only waits for the payment. */
  bookSold?: boolean;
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
    .toSorted((left, right) => left.due.localeCompare(right.due))[0];
  if (open === undefined) return { state: "paid", on: null };
  const { due, description } = open;
  return {
    state: lastOnTime(due) < ledger.today ? "late" : "open",
    on: due,
    ...(description ? { name: description } : {}),
  };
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
  const semestersFor = (id: string): string[] => ledger.details.semesters[id] ?? [];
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
      ? {
          id: current.id,
          start: current.start,
          end: current.end,
          agreed: current.agreed,
          semesters: semestersFor(current.id),
        }
      : null,
    last: last
      ? {
          id: last.id,
          start: last.start,
          end: last.endedOn ?? last.end,
          semesters: semestersFor(last.id),
        }
      : null,
    fee: due("ENROLLMENT_FEE"),
    book: due("MATERIAL"),
  };
}

/** Read for the one person on the screen, never for the whole board. */
export async function readSemesterEnrollment(
  { database, staffUser, now }: OrganizationContext,
  input: {
    studentId: string;
    stageId: string | null;
    semester: { start: string; end: string };
  },
): Promise<SemesterEnrollment | null> {
  if (!holdsCapability(staffUser, "contracts-receivables")) return null;
  const { studentId, stageId, semester } = input;
  const ledger = await finance(database, staffUser.id).studentLedger({ studentId, now });
  const books = await readMaterialCoverage(database, [studentId]);
  const waiting = books.get(studentId)?.awaitingPayment;
  return {
    ...semesterEnrollment(ledger, semester),
    bookSold: stageId !== null && (waiting?.has(stageId) ?? false),
  };
}
