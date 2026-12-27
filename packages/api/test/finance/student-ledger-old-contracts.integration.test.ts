import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db, type TransactionClient } from "@lazuli/db";
import { closeEnrollment, leavingOn, removeEnrollment } from "@lazuli/domain/student-ledger";
import type { LedgerCharge, LedgerEnrollment, StudentLedger } from "@lazuli/validators";
import { finance } from "../../src/finance/index.js";
import { ledgerPage, newCharge, type LedgerPage } from "../support/ledger-scenario.js";
import type { Scene } from "../support/restructure-scenario.js";
import { rolledBack, siblingsFixture, type SchoolFixture } from "../support/termination-fixture.js";

const TODAY = "2026-01-30";
void after(() => db.$disconnect());

type World = { tx: TransactionClient; school: SchoolFixture; page: LedgerPage };
/** Contracts as they were before enrollments had a table, and the deploy script did not run yet. */
async function world(work: (input: World) => Promise<void>): Promise<void> {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    const students = { in: [school.studentId, school.siblingId] };
    await tx.contract.updateMany({
      where: { studentId: students },
      data: { registrationId: null },
    });
    await tx.registrationEnrollment.deleteMany({
      where: { registration: { studentId: students } },
    });
    await tx.$executeRaw`DELETE FROM registrations
      WHERE student_id IN (${school.studentId}::uuid, ${school.siblingId}::uuid)`;
    const service = finance(tx, school.actorId);
    const page = await ledgerPage({ tx, service, contractId: school.contractId } as Scene);
    await work({ tx, school, page });
  });
}

type Seen = Pick<StudentLedger, "enrollments" | "charges" | "balances" | "unlinkedClasses">;
const seen = ({ enrollments, charges, balances, unlinkedClasses }: StudentLedger): Seen => ({
  enrollments,
  charges,
  balances,
  unlinkedClasses,
});
/** Undoes and redoes the last change twice, each time to exactly what the page had shown. */
async function assertGoesAndComes({ page }: World, before: StudentLedger): Promise<void> {
  const written = page.ledger;
  assert.equal(written.changes.length, before.changes.length + 1);
  const { id } = written.changes.at(-1)!;
  for (let turn = 0; turn < 2; turn += 1) {
    await page.revert(id);
    assert.deepEqual(seen(page.ledger), seen(before));
    await page.revert(id);
    assert.deepEqual(seen(page.ledger), seen(written));
  }
}
const sendable = (charges: LedgerCharge[]): LedgerCharge[] =>
  charges.map((row) => ({ ...row, extended: row.extended ?? null }));
const leavingAll = ({ page: { ledger } }: World): ReturnType<typeof leavingOn> =>
  leavingOn(ledger.details.openStays, {
    chosen: ledger.enrollments[0]!.classes.map(({ id }) => id),
    on: TODAY,
  });
const next = (): LedgerEnrollment => ({
  id: randomUUID(),
  contractId: randomUUID(),
  classes: [],
  agreed: true,
  start: "2026-07-01",
  end: "2026-12-31",
  endedOn: null,
  monthly: 30_000,
  former: [],
  rules: [
    { from: null, terms: { lateFee: 0, interest: null, punctuality: null, discount: 1_000 } },
  ],
  risk: false,
  credits: [],
});

void test("an old contract changes a charge, takes a fee and receives", async () => {
  await world(async (input) => {
    const { page, school } = input;
    const [first, second] = school.installmentIds as [string, string];
    let before = page.ledger;
    await page.change(second, { due: "2026-02-20", cents: 28_000 });
    assert.equal(page.charge(second).cents, 28_000);
    await assertGoesAndComes(input, before);
    before = page.ledger;
    const enrollmentId = before.enrollments[0]!.id;
    const fee = newCharge({ kind: "ENROLLMENT_FEE", description: "Taxa", enrollmentId });
    await page.save({ enrollments: before.enrollments, charges: [...before.charges, fee] });
    await assertGoesAndComes(input, before);
    before = page.ledger;
    await page.receive({ id: first, on: "2026-01-30", cents: 30_000 });
    await assertGoesAndComes(input, before);
  });
});

void test("an old contract ends, with its class and its charges", async () => {
  await world(async (input) => {
    const { page } = input;
    const before = page.ledger;
    const enrollmentId = before.enrollments[0]!.id;
    const leaving = leavingAll(input);
    const { ledger } = closeEnrollment(before, {
      enrollmentId,
      on: TODAY,
      overdue: "keep",
      coming: "cancel",
      fee: null,
      joined: null,
      leaving,
    });
    await page.save(
      { enrollments: ledger.enrollments, charges: sendable(ledger.charges) },
      { closing: { enrollmentId, reason: "COMPLETED", on: TODAY, leaving } },
    );
    assert.equal(page.ledger.enrollments[0]!.endedOn, TODAY);
    await assertGoesAndComes(input, before);
  });
});

void test("an old contract recorded by mistake leaves whole", async () => {
  await world(async (input) => {
    const { page } = input;
    const before = page.ledger;
    const enrollmentId = before.enrollments[0]!.id;
    const leaving = before.enrollments[0]!.classes.map(({ id }) => ({ stayId: id, on: null }));
    const ledger = removeEnrollment(before, { enrollmentId, leaving });
    await page.save(
      { enrollments: ledger.enrollments, charges: sendable(ledger.charges) },
      { closing: { enrollmentId, reason: "MISTAKE", on: TODAY, leaving } },
    );
    assert.deepEqual(page.ledger.enrollments, []);
    await assertGoesAndComes(input, before);
  });
});

void test("an old contract is renewed, and ends in the same save or goes on", async () => {
  for (const ends of [false, true])
    await world(async (input) => {
      const { page, tx } = input;
      const before = page.ledger;
      const [prior] = before.enrollments;
      const row = next();
      const tuition = newCharge({
        kind: "TUITION",
        description: "",
        enrollmentId: row.id,
        due: "2026-07-10",
        cents: 30_000,
      });
      const leaving = leavingAll(input);
      const enrollmentId = prior!.id;
      const { ledger } = closeEnrollment(before, {
        enrollmentId,
        on: TODAY,
        overdue: "keep",
        coming: "cancel",
        fee: null,
        joined: null,
        leaving,
      });
      const from = ends ? ledger : before;
      await page.save(
        {
          enrollments: [...from.enrollments, row],
          charges: [...(ends ? sendable(from.charges) : from.charges), tuition],
        },
        {
          sheet: { enrollmentId: row.id, renews: enrollmentId, agreedOn: TODAY },
          ...(ends && { closing: { enrollmentId, reason: "COMPLETED", on: TODAY, leaving } }),
        },
      );
      assert.deepEqual(page.ledger.enrollments.at(-1), row);
      assert.equal(page.ledger.enrollments[0]!.endedOn, ends ? TODAY : null);
      const contract = await tx.contract.findUniqueOrThrow({ where: { id: row.contractId! } });
      assert.equal(contract.renewedFromId, prior!.contractId);
      await assertGoesAndComes(input, before);
    });
});

void test("without the school settings, a renewal keeps its terms and a new contract what was typed", async () => {
  await world(async (input) => {
    const { page, tx, school } = input;
    await tx.contract.updateMany({
      where: { studentId: school.studentId },
      data: { cancellationFeePct: 15, commandId: null, commandFingerprint: null },
    });
    await tx.financeSettings.deleteMany();
    await page.reload();
    for (const renews of [page.ledger.enrollments[0]!.id, undefined]) {
      const before = page.ledger;
      const row = next();
      await page.save(
        { enrollments: [...before.enrollments, row], charges: before.charges },
        { sheet: { enrollmentId: row.id, renews, agreedOn: TODAY } },
      );
      assert.deepEqual(
        page.ledger.enrollments.find(({ id }) => id === row.id),
        row,
      );
      const contract = await tx.contract.findUniqueOrThrow({ where: { id: row.contractId! } });
      assert.equal(contract.cancellationFeePct?.toNumber() ?? null, renews ? 15 : null);
      assert.equal(contract.interestRatePctMonthly, null);
      assert.equal(contract.punctualityDiscountPct, null);
      assert.equal(contract.tuitionCeilingCents, 30_000);
      await assertGoesAndComes(input, before);
      await page.revert(page.ledger.changes.at(-1)!.id);
    }
  });
});
