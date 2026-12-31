import assert from "node:assert/strict";
import { db, type TransactionClient } from "@lazuli/db";

const POLL_MS = 10;
const TRIES = 300;

/** Until another transaction stands in line for something this one holds. */
async function someoneWaitsFor(pid: number): Promise<void> {
  for (let tries = 0; tries < TRIES; tries += 1) {
    const waiting = await db.$queryRaw<object[]>`
      select pid from pg_stat_activity where ${pid}::int = any(pg_blocking_pids(pid))
    `;
    if (waiting.length > 0) return;
    await new Promise((resolve) => {
      setTimeout(resolve, POLL_MS);
    });
  }
  assert.fail("The second confirmation never waited for the first one.");
}

/** Sends `second` after `first` has written everything and before it commits. */
export async function sentWhileOpen<T>(
  first: (tx: TransactionClient) => Promise<T>,
  second: (tx: TransactionClient) => Promise<T>,
): Promise<{ first: T; second: PromiseSettledResult<T> }> {
  let other: Promise<T> | undefined;
  const result = await db.$transaction(async (tx) => {
    const [own] = await tx.$queryRaw<{ pid: number }[]>`select pg_backend_pid() as pid`;
    assert.ok(own);
    const written = await first(tx);
    other = db.$transaction(second);
    other.catch(() => null);
    await someoneWaitsFor(own.pid);
    return written;
  });
  assert.ok(other);
  const [settled] = await Promise.allSettled([other]);
  return { first: result, second: settled };
}
