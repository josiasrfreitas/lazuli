import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { createCaller } from "@lazuli/api";
import { db } from "@lazuli/db";
import { quoteSettlement, settlementKnownOn } from "@lazuli/domain";
import type { LedgerCharge, StudentLedger } from "@lazuli/validators";
import { ADMIN, contextFor } from "../support/finance-test-support.js";
import { cleanStudentLedgers } from "../support/ledger-scenario.js";
import { cleanPaymentLedger, negotiate, pay, type Item } from "../support/payment-ledger.js";
import { paymentFixture } from "../support/payment-operation.js";

const PREFIX = "Student ledger correction ";
const NOW = new Date("2026-04-10T15:00:00Z");
const caller = createCaller(contextFor(ADMIN, NOW)).finance;
void after(async () => {
  await cleanStudentLedgers(PREFIX);
  await cleanPaymentLedger(PREFIX);
  await db.$disconnect();
});

type Receipt = LedgerCharge["receipts"][number];
type Told = { charge: LedgerCharge; balance: number | undefined; prices: number[] };
const DAYS = ["2026-01-30", "2026-02-05", "2026-02-12", "2026-02-20", "2026-03-01"];
const LATER = ["2026-03-10", "2026-03-15", "2026-04-10", "2026-08-01"];
const told = ({ charges, balances, timelines }: StudentLedger, id: string): Told => ({
  charge: charges.find((row) => row.id === id)!,
  balance: balances[id],
  prices: [...DAYS, ...LATER].map(
    (on) => quoteSettlement(settlementKnownOn(timelines[id]!, on)).settlementCents,
  ),
});

type Base = Pick<
  Parameters<typeof caller.saveStudentLedger>[0],
  "studentId" | "commandId" | "text" | "version" | "enrollments"
>;
const base = (ledger: StudentLedger): Base => ({
  studentId: ledger.studentId,
  commandId: randomUUID(),
  text: "Correção de teste",
  version: ledger.version,
  enrollments: { put: [], remove: [] },
});

/** The preview is saved as it came, then undone and redone, each in a transaction of its own. */
async function assertCorrects(
  item: Item,
  correct: (receipts: Receipt[]) => Receipt[],
): Promise<void> {
  const { studentId } = await db.contract.findUniqueOrThrow({ where: { id: item.contractId } });
  const id = item.installmentId;
  const before = await caller.studentLedger({ studentId });
  const charge = before.charges.find((row) => row.id === id)!;
  const receipts = correct(charge.receipts);
  const put = [{ ...charge, receipts, settled: receipts.length > 0 ? charge.settled : null }];
  const seen = await caller.previewStudentLedger({
    ...base(before),
    charges: { put, remove: [] },
  });
  const wanted = seen.charges.find((row) => row.id === id)!;
  const saved = await caller.saveStudentLedger({
    ...base(before),
    charges: { put: [wanted], remove: [] },
  });
  assert.deepEqual(told(saved, id), told(seen, id));
  const changeId = saved.changes.at(-1)!.id;
  const flip = (ledger: StudentLedger): Promise<StudentLedger> =>
    caller.revertStudentLedger({
      studentId,
      commandId: randomUUID(),
      version: ledger.version,
      changeId,
      reach: "ONLY",
    });
  const undone = await flip(saved);
  assert.deepEqual(told(undone, id), told(before, id));
  assert.deepEqual(told(await flip(undone), id), told(saved, id));
}

const AGREED = [
  { now: new Date("2026-02-10T15:00:00Z"), newDueDate: "2026-02-20", reductionCents: 500 },
  { now: new Date("2026-02-25T15:00:00Z"), newDueDate: "2026-03-10", reductionCents: 0 },
];
const CORRECTIONS: [string, (receipt: Receipt) => Receipt | null][] = [
  ["17/02, 150,27", (row) => ({ ...row, on: "2026-02-17", cents: 15_027 })],
  ["15/03, 150,27", (row) => ({ ...row, on: "2026-03-15", cents: 15_027 })],
  ["10/02, the day of the agreement", (row) => ({ ...row, on: "2026-02-10" })],
  ["28/01, on time", (row) => ({ ...row, on: "2026-01-28" })],
  ["only the amount", (row) => ({ ...row, cents: 15_027 })],
  ["less than the interest", (row) => ({ ...row, on: "2026-03-15", cents: 301 })],
  ["removed", () => null],
];
const CHARGES = [
  undefined,
  { lateFeeCents: 350 },
  { interestCents: 123 },
  { forgiveCharges: true },
];
for (const agreements of [1, 2])
  for (const [name, correct] of CORRECTIONS)
    for (const order of ["agreement first", "receipt first"])
      void test(`${agreements} agreement(s), ${order}, corrected to ${name}`, async () => {
        for (const charges of CHARGES) {
          const item = await paymentFixture(PREFIX);
          const receive = async (): Promise<{ id: string; amountCents: number }> =>
            pay(item, { date: "2026-02-05", amountCents: 20_000, ...(charges && { charges }) });
          if (order === "receipt first") await receive();
          for (const terms of AGREED.slice(0, agreements))
            await negotiate(
              item,
              order === "receipt first" ? { ...terms, reductionCents: 0 } : terms,
            );
          if (order === "agreement first") await receive();
          await assertCorrects(item, ([first]) => {
            const next = correct(first!);
            return next ? [next] : [];
          });
        }
      });
