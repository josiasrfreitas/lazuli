import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { createCaller } from "@lazuli/api";
import { db } from "@lazuli/db";
import { accountOf, expectedOn } from "@lazuli/domain/student-ledger";
import type { LedgerCharge, StudentLedger } from "@lazuli/validators";
import { cleanStudentLedgers, ledgerPage, sibling } from "../support/ledger-scenario.js";
import { now, scenario, type Scene } from "../support/restructure-scenario.js";
import { ADMIN, contextFor } from "../support/finance-test-support.js";
import { cleanPaymentOperations, paymentFixture } from "../support/payment-operation.js";

const contract = {
  lines: [
    ["2025-12-31", 30_000],
    ["2026-02-28", 30_000],
  ] as [string, number][],
  interestPct: 2,
  term: ["2025-12-01", "2026-12-31"] as [string, string],
};
const TODAY = "2026-01-30";
const PREFIX = "Student ledger safety ";
void after(async () => {
  await cleanStudentLedgers(PREFIX);
  await cleanPaymentOperations(PREFIX);
  await db.$disconnect();
});

const PAID: NonNullable<LedgerCharge["settled"]> = {
  punctual: 0,
  lateFee: 0,
  interest: 0,
  forgiven: 0,
  excess: 0,
  pending: 0,
};
const pix = (cents: number, id: string = randomUUID()): LedgerCharge["receipts"][number] => ({
  id,
  on: TODAY,
  cents,
  method: "PIX",
});

/** A student somebody else pays for. */
async function stranger(scene: Scene): Promise<{ studentId: string; chargeId: string }> {
  const { id } = await scene.tx.payer.create({ data: { name: "Outro Pagador" } });
  return sibling({ tx: scene.tx, payerId: id });
}

void test("a receipt's identity belongs to one charge, so undoing never reaches another student", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const [id] = scene.ids as [string];
    const { studentId, chargeId } = await stranger(scene);
    const other = await ledgerPage(scene, studentId);
    const receiptId = await page.receive({ id, on: TODAY, cents: 30_600 });
    await assert.rejects(
      other.change(chargeId, { receipts: [pix(8_000, receiptId)], settled: PAID }),
      /já foi usado em outra cobrança/,
    );
    const [, soon] = scene.ids as [string, string];
    await assert.rejects(
      page.change(soon, { receipts: [pix(30_000, receiptId)], settled: PAID }),
      /já foi usado em outra cobrança/,
    );
  });
});

void test("undoing leaves alone money that got the same identity some other way", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const [id] = scene.ids as [string];
    const { studentId, chargeId } = await stranger(scene);
    const other = await ledgerPage(scene, studentId);
    const receiptId = await page.receive({ id, on: TODAY, cents: 30_600 });
    await other.change(chargeId, { receipts: [pix(8_000)], settled: PAID });
    await scene.tx.paymentAllocation.updateMany({
      where: { installmentId: chargeId },
      data: { receiptId },
    });
    await page.reload();
    await page.revert(page.ledger.changes.at(-1)!.id);
    assert.equal(page.ledger.balances[id], 30_000);
    await other.reload();
    assert.equal(other.ledger.balances[chargeId], 0);
    // Whoever has a repeated identity from before still undoes and redoes, on both sides.
    await page.revert(page.ledger.changes.at(-1)!.id);
    assert.equal(page.ledger.balances[id], 0);
    const paid = other.ledger.charges;
    await scene.tx.studentLedgerChange.updateMany({
      where: { studentId },
      data: {
        charges: other.ledger.changes.at(-1)!.charges.map((row) => ({ ...row, after: paid[0]! })),
      },
    });
    await other.reload();
    const changeId = other.ledger.changes.at(-1)!.id;
    await other.revert(changeId);
    assert.equal(other.ledger.balances[chargeId], 8_000);
    await other.revert(changeId);
    assert.deepEqual(other.ledger.charges, paid);
  });
});

void test("one save receives from one payer, whether or not the payment is described", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const [id] = scene.ids as [string];
    const { studentId, chargeId } = await stranger(scene);
    const owner = await scene.tx.orderBeneficiary.findFirstOrThrow({
      where: { studentId },
      include: { order: true },
    });
    const [open] = await scene.service.payerOpenCharges({
      studentId: page.studentId,
      payerId: owner.order.payerId!,
      now,
    });
    const { wanted, receiptId } = page.paid({ id, on: TODAY, cents: 30_600 });
    const receipt = pix(1_000);
    const settled = PAID;
    const others = [{ chargeId, version: open!.version, receipt, settled }];
    const payments = [{ id: randomUUID(), receiptIds: [receiptId, receipt.id] }];
    for (const extra of [{ others }, { others, payments }])
      await assert.rejects(page.save(wanted, extra), /pagador/);
    // Without any money of its own, the other student's payer still has to be this one's.
    const same = { enrollments: page.ledger.enrollments, charges: page.ledger.charges };
    await assert.rejects(page.save(same, { others }), /pagador/);
    assert.equal(await scene.tx.paymentEntry.count({ where: { payerId: scene.payerId } }), 0);
  });
});

for (const interestPct of [2, 3.11])
  void test(`the rest is forgiven even when the money does not cover the interest, ${interestPct}%`, async () => {
    for (const cents of [1, 599, 600, 601, 823, 1_000])
      await scenario({ ...contract, interestPct }, async (scene) => {
        const page = await ledgerPage(scene);
        const [id] = scene.ids as [string];
        const before = page.ledger;
        const { total } = expectedOn(accountOf(page.ledger, page.charge(id)), TODAY);
        assert.ok(total > cents);
        await page.receive({ id, on: TODAY, cents, answer: "forgive" });
        assert.equal(page.ledger.balances[id], 0);
        assert.equal(expectedOn(accountOf(page.ledger, page.charge(id)), "2026-06-30").total, 0);
        const saved = page.ledger;
        const change = saved.changes.at(-1)!;
        const undone = await page.revert(change.id);
        assert.deepEqual(undone.balances, before.balances);
        const redone = await page.revert(change.id);
        assert.deepEqual(redone.charges, saved.charges);
      });
  });

type Payer = { studentId: string; chargeId: string; payerId: string };
async function family(payerId?: string): Promise<Payer> {
  const { installmentId, contractId, payerId: paidBy } = await paymentFixture(PREFIX, payerId);
  const { studentId } = await db.contract.findUniqueOrThrow({ where: { id: contractId } });
  return { studentId, chargeId: installmentId, payerId: paidBy };
}

type Caller = ReturnType<typeof createCaller>["finance"];
/** Receives for one student and, from the same payer, for the other. */
async function receiveBoth(
  caller: Caller,
  { own, other }: { own: Payer; other: Payer },
): Promise<StudentLedger> {
  const { studentId, payerId } = own;
  const ledger = await caller.studentLedger({ studentId });
  const open = await caller.payerOpenCharges({ studentId, payerId });
  const row = open.find(({ charge }) => charge.id === other.chargeId)!;
  const charge = ledger.charges.find(({ id }) => id === own.chargeId)!;
  const paid = { receipts: [pix(1_000)], settled: PAID };
  return caller.saveStudentLedger({
    studentId,
    commandId: randomUUID(),
    version: ledger.version,
    text: "Recebimento de teste",
    enrollments: { put: [], remove: [] },
    charges: { put: [{ ...charge, ...paid }], remove: [] },
    others: [{ chargeId: row.charge.id, version: row.version, receipt: pix(1_000), settled: PAID }],
  });
}

const reasonsOf = (results: PromiseSettledResult<StudentLedger>[]): Error[] =>
  results
    .filter((row): row is PromiseRejectedResult => row.status === "rejected")
    .map(({ reason }) => reason as Error);

void test("two people receiving from the same family at once never meet an internal error", async () => {
  const caller = createCaller(contextFor(ADMIN, now)).finance;
  for (let round = 0; round < 6; round += 1) {
    const first = await family();
    const second = await family(first.payerId);
    const results = await Promise.allSettled([
      receiveBoth(caller, { own: first, other: second }),
      receiveBoth(caller, { own: second, other: first }),
    ]);
    const failures = reasonsOf(results);
    assert.equal(failures.length, 1);
    assert.match(String(failures[0]), /mudou|ao mesmo tempo/);
    assert.equal((failures[0] as Error & { code?: string }).code, "CONFLICT");
  }
});

void test("the same receipt sent at once for two students of different payers is entered once", async () => {
  const caller = createCaller(contextFor(ADMIN, now)).finance;
  for (let round = 0; round < 6; round += 1) {
    const receiptId = randomUUID();
    const rows = [await family(), await family()];
    const ledgers = await Promise.all(
      rows.map(({ studentId }) => caller.studentLedger({ studentId })),
    );
    const results = await Promise.allSettled(
      ledgers.map(({ studentId, version, charges }) =>
        caller.saveStudentLedger({
          studentId,
          commandId: randomUUID(),
          version,
          text: "Recebimento de teste",
          enrollments: { put: [], remove: [] },
          charges: {
            put: [{ ...charges[0]!, receipts: [pix(1_221, receiptId)], settled: PAID }],
            remove: [],
          },
        }),
      ),
    );
    const failures = reasonsOf(results);
    assert.equal(failures.length, 1);
    assert.match(String(failures[0]), /já foi usado em outra cobrança/);
    assert.equal((failures[0] as Error & { code?: string }).code, "CONFLICT");
    assert.equal(await db.paymentAllocation.count({ where: { receiptId } }), 1);
  }
});
