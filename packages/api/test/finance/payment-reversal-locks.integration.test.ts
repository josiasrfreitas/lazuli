import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, describe, it } from "node:test";
import { db } from "@lazuli/db";
import { finance } from "../../src/finance/index.js";
import { lockStudent, lockStudentContracts } from "../../src/students/lock.js";
import { cancel, cleanPaymentLedger, pay, recordedBalance } from "../support/payment-ledger.js";
import { ADMIN } from "../support/finance-test-support.js";
import { PAYMENT_NOW, paymentFixture } from "../support/payment-operation.js";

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
  assert.fail("Nobody ever waited for this transaction.");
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

type Reversal = Parameters<ReturnType<typeof finance>["reversePayment"]>[0];

/** Sends `second` while `first` has written its reversal and not committed yet. */
async function sentWhileOpen(
  first: Reversal,
  second: Reversal,
): Promise<{ firstId: string; other: PromiseSettledResult<{ id: string; amountCents: number }> }> {
  let other: Promise<{ id: string; amountCents: number }> | undefined;
  const { id } = await db.$transaction(async (tx) => {
    const [own] = await tx.$queryRaw<{ pid: number }[]>`select pg_backend_pid() as pid`;
    assert.ok(own);
    const reversal = await finance(tx, ADMIN.id).reversePayment(first, PAYMENT_NOW);
    other = db.$transaction((elsewhere) =>
      finance(elsewhere, ADMIN.id).reversePayment(second, PAYMENT_NOW),
    );
    other.catch(() => null);
    await someoneWaitsFor(own.pid);
    return reversal;
  });
  assert.ok(other);
  const [settled] = await Promise.allSettled([other]);
  return { firstId: id, other: settled };
}

async function partialCancellation(): Promise<{
  item: Awaited<ReturnType<typeof paymentFixture>>;
  values: Reversal;
}> {
  const item = await paymentFixture(PREFIX);
  const payment = await pay(item, { date: "2026-01-20", amountCents: 12_000 });
  const allocation = await db.paymentAllocation.findFirstOrThrow({
    where: { paymentEntryId: payment.id },
  });
  const values: Reversal = {
    commandId: randomUUID(),
    paymentEntryId: payment.id,
    kind: "CANCELLATION",
    reason: "Data errada",
    seenAvailableCents: payment.amountCents,
    allocations: [{ paymentAllocationId: allocation.id, amountCents: 4_000 }],
  };
  return { item, values };
}

void describe("the same reversal sent twice at the same time", () => {
  void it("answers the second with the first one's result and takes the money back once", async () => {
    const { item, values } = await partialCancellation();
    const { firstId, other } = await sentWhileOpen(values, values);
    assert.equal(other.status, "fulfilled", String(other.status === "rejected" && other.reason));
    assert.equal(other.value.id, firstId);
    assert.equal(other.value.amountCents, 4_000);
    assert.equal(
      await db.paymentReversal.count({ where: { paymentEntryId: values.paymentEntryId } }),
      1,
    );
    assert.equal(await recordedBalance(item), 92_000);
  });

  void it("still refuses the same identity with other data", async () => {
    const { item, values } = await partialCancellation();
    const { other } = await sentWhileOpen(values, { ...values, reason: "Outro motivo" });
    assert.equal(other.status, "rejected");
    assert.match(String(other.reason), /já foi usada com outros dados/u);
    assert.equal(await recordedBalance(item), 92_000);
  });
});
