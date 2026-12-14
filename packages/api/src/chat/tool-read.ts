import type { DatabaseClient, TransactionClient } from "@lazuli/db";

export type ChatToolRead = <T>(read: (tx: TransactionClient) => T | Promise<T>) => Promise<T>;

/** Build any per-call catalog client inside read, bound to tx, including its pinned $kysely.
 * Never pass the outer client into a tool. The caller persists its own ledger separately. */
export function withChatToolRead<T>(
  db: DatabaseClient,
  read: (tx: TransactionClient) => T | Promise<T>,
): Promise<T> {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    return read(tx);
  });
}
