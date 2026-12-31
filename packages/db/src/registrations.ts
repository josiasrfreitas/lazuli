import type { TransactionClient } from "./client.js";
import { Prisma } from "./generated/prisma/client.js";
import {
  HOLD_PERIODS,
  KEEP_PERIODS,
  droppedWith,
  lockStudents,
  syncRegistrations,
  syncSemesters,
  type Query,
} from "./registration-sync.js";

export type RegistrationDatabase = Pick<TransactionClient, "$queryRaw">;

/** The shared statements use $1, $2…, since the deploy script runs them without Prisma. */
export const queryOf =
  (database: RegistrationDatabase): Query =>
  (text, values) => {
    const order = [...text.matchAll(/\$(\d+)/gu)].map((match) => values[Number(match[1]) - 1]);
    return database.$queryRaw(Prisma.sql(text.split(/\$\d+/u), ...order));
  };

/**
 * Keeps contract, class and registration together. Call it in the same transaction, after any
 * change to a contract or a class entry: repeating it does nothing, it never refuses, and what is
 * not certain, or was linked by hand, stays as it is.
 */
export async function settleRegistrations(
  database: RegistrationDatabase,
  studentIds: string[],
): Promise<void> {
  await syncRegistrations(queryOf(database), { studentIds });
}

/**
 * Whether linking would leave out this registration, known only by its class, once the contract
 * went up to this day: the class then belongs to the contract.
 */
export async function wouldLeave(
  database: RegistrationDatabase,
  { registrationId, ...change }: { registrationId: string } & Parameters<typeof droppedWith>[1],
): Promise<boolean> {
  const dropped = await droppedWith(queryOf(database), change);
  return dropped.includes(registrationId);
}

/** For whoever changes several students at once, before the first change. */
export async function lockRegistrations(
  database: RegistrationDatabase,
  studentIds: string[],
): Promise<void> {
  if (studentIds.length > 0) await lockStudents(queryOf(database), studentIds);
}

/** For whoever locks one student on its own, before that lock. */
export async function keepPeriods(database: RegistrationDatabase): Promise<void> {
  await database.$queryRaw(Prisma.raw(`SELECT ${KEEP_PERIODS} IS NULL AS locked`));
}

/** For whoever changes the dates of a semester, before the change and after every other lock. */
export async function holdPeriods(database: RegistrationDatabase): Promise<void> {
  await database.$queryRaw(Prisma.raw(`SELECT ${HOLD_PERIODS} IS NULL AS locked`));
}

/** Once a semester is new or has other dates, for the registrations of every student. */
export async function settleSemesters(database: RegistrationDatabase): Promise<void> {
  await syncSemesters(queryOf(database), null);
}
