import { createHash } from "node:crypto";
import { badRequest } from "../../trpc/errors.js";
import type { FinanceDatabase } from "./shared.js";

/**
 * Runs a confirmation once per command, inside the transaction that writes it. Sent again, even at
 * the same time, it gives the first answer without looking at what changed since; with other data
 * it is refused. `run` takes its own locks and stores the fingerprint beside the command.
 */
export async function confirmOnce<Row extends { fingerprint: string }, Result>(
  database: Pick<FinanceDatabase, "$executeRaw">,
  command: {
    /** As validated: the stored fingerprints depend on every field and on their order. */
    values: { commandId: string };
    find: () => Promise<Row | null>;
    replay: (previous: Row) => Result;
    /** What staff read when the command was already used with other data. */
    reused: string;
    run: (fingerprint: string) => Promise<Result>;
  },
): Promise<Result> {
  const { values, find, replay, reused, run } = command;
  await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${values.commandId}, 0))`;
  const fingerprint = createHash("sha256").update(JSON.stringify(values)).digest("hex");
  const previous = await find();
  if (!previous) return run(fingerprint);
  if (previous.fingerprint !== fingerprint) throw badRequest(reused);
  return replay(previous);
}
