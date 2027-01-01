import { createHash } from "node:crypto";
import { badRequest } from "../../trpc/errors.js";
import type { FinanceDatabase } from "./shared.js";

/**
 * Call first inside the transaction of a confirmation. The same command sent twice waits here for
 * the first one and finds what it saved, to answer again; with other data it is refused. A new
 * command gets no `previous` and saves the fingerprint beside its identity.
 */
export async function claimCommand<Row extends { fingerprint: string }>(
  database: Pick<FinanceDatabase, "$executeRaw">,
  command: {
    /** As validated: the saved fingerprints depend on every field and on their order. */
    values: { commandId: string };
    find: () => Promise<Row | null>;
    /** What staff read when the command was already used with other data. */
    reused: string;
  },
): Promise<{ fingerprint: string; previous: Row | null }> {
  const { values, find, reused } = command;
  await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${values.commandId}, 0))`;
  const fingerprint = createHash("sha256").update(JSON.stringify(values)).digest("hex");
  const previous = await find();
  if (previous && previous.fingerprint !== fingerprint) throw badRequest(reused);
  return { fingerprint, previous };
}
