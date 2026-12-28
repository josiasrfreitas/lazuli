import { randomUUID } from "node:crypto";
import type { LedgerCharge, StudentLedger } from "@lazuli/validators";
import { lockStudentContracts } from "../../students/lock.js";
import { linkEntries, lockInstallments } from "./payment-store.js";
import { sortStrings, type FinanceDatabase } from "./shared.js";
import { chargeTitle, factsChange } from "./student-ledger-facts.js";
import { json, ownersOf } from "./student-ledger-save.js";
import { readStudentLedger } from "./student-ledger.js";

type Outside = {
  database: FinanceDatabase;
  /** Whose page it was done on; without it, whoever owns the first charge. */
  studentId: string | undefined;
  installmentIds: string[];
  actorId: string;
  now: Date;
  /** The sentence of the history, given the charges in words. */
  text: (what: string) => string;
};
const MAX_SENTENCE = 500;

const named = ([first, ...others]: LedgerCharge[]): string => {
  const title = first ? chargeTitle(first).toLowerCase() : "";
  if (others.length === 0) return title;
  return `${title} e mais ${others.length}`;
};

/**
 * Money moved by a window that does not show the ledger. It is kept in the history of the finance
 * page together with what it did, so it is seen, undone and redone there like any other change.
 */
export async function inLedgerHistory<T>(change: Outside, work: () => Promise<T>): Promise<T> {
  const { database, installmentIds, now } = change;
  const owners = await ownersOf(database, installmentIds);
  const studentIds = sortStrings([...new Set(owners.values())]);
  for (const id of studentIds) await lockStudentContracts(database, id);
  await lockInstallments(database, installmentIds);
  await linkEntries(database, installmentIds);
  const readAll = async (): Promise<Map<string, StudentLedger>> => {
    const ledgers = new Map<string, StudentLedger>();
    for (const studentId of studentIds)
      ledgers.set(studentId, await readStudentLedger(database, { studentId, now }));
    return ledgers;
  };
  const before = await readAll();
  const result = await work();
  const after = await readAll();
  const first = change.studentId ?? owners.get(installmentIds[0] ?? "") ?? "";
  const changed = studentIds
    .map((studentId) => ({
      studentId,
      ...factsChange(before.get(studentId)!, after.get(studentId)!),
    }))
    .filter(({ charges, enrollments }) => charges.length + enrollments.length > 0)
    .toSorted(
      (left, right) => Number(right.studentId === first) - Number(left.studentId === first),
    );
  const [own, ...others] = changed;
  if (!own) return result;
  const moved = changed
    .flatMap(({ charges }) => charges)
    .flatMap(({ id, before: row }) => (row && installmentIds.includes(id) ? [row] : []));
  await database.studentLedgerChange.create({
    data: {
      id: randomUUID(),
      createdAt: now,
      studentId: own.studentId,
      text: change.text(named(moved)).slice(0, MAX_SENTENCE),
      actorId: change.actorId,
      enrollments: json(own.enrollments),
      charges: json(own.charges),
      others: json(
        others.flatMap(({ studentId, charges }) =>
          charges.flatMap(({ id, before: was, after: is }) =>
            was && is ? [{ studentId, id, before: was, after: is }] : [],
          ),
        ),
      ),
    },
  });
  return result;
}
