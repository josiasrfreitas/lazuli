import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { db } from "@lazuli/db";
import { lockStudent, lockStudentContracts } from "../../src/students/lock.js";
import { cancel, cleanPaymentLedger, pay, recordedBalance } from "../support/payment-ledger.js";
import { paymentFixture } from "../support/payment-operation.js";

const PREFIX = "Reversal locks ";
const POLL_MS = 10;
const TRIES = 300;

void after(async () => {
  await cleanPaymentLedger(PREFIX);
  await db.$disconnect();
});

/** Until the other transaction stands in line for something this one holds. */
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
  assert.fail("The cancellation never waited for the student.");
}

void describe("a receipt cancelled while somebody else changes the student", () => {
  void it("waits for them instead of crossing, and then goes on", async () => {
    const item = await paymentFixture(PREFIX);
    const payment = await pay(item, { date: "2026-01-20", amountCents: 20_000 });
    const { studentId } = await db.contract.findUniqueOrThrow({ where: { id: item.contractId } });
    let cancelled: Promise<void> | undefined;
    await db.$transaction(async (tx) => {
      const [own] = await tx.$queryRaw<{ pid: number }[]>`select pg_backend_pid() as pid`;
      assert.ok(own);
      // The order every change of a student follows: the student, the contracts, then the money.
      await lockStudent(tx, studentId);
      cancelled = cancel(payment);
      cancelled.catch(() => null);
      await someoneWaitsFor(own.pid);
      await lockStudentContracts(tx, studentId);
      await tx.$queryRaw`select id from "PaymentEntry" where id = ${payment.id}::uuid for update`;
    });
    await cancelled;
    assert.equal(await recordedBalance(item), 100_000);
  });
});
