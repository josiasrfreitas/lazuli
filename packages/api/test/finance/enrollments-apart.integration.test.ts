import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db, type TransactionClient } from "@lazuli/db";
import { settleRegistrations } from "@lazuli/db/registrations";
import { closeEnrollment, leavingOn, postpone } from "@lazuli/domain/student-ledger";
import type { LedgerEnrollment, StudentLedger } from "@lazuli/validators";
import { finance } from "../../src/finance/index.js";
import { ledgerPage, type LedgerPage } from "../support/ledger-scenario.js";
import type { Scene } from "../support/restructure-scenario.js";
import { rolledBack, siblingsFixture, type SchoolFixture } from "../support/termination-fixture.js";

// The fixture's contract goes from 01/01 to 01/05, with tuitions on the 10th of its four months.
const TODAY = "2026-01-30";
const CURRENT_END = "2026-05-01";
void after(() => db.$disconnect());

type World = {
  tx: TransactionClient;
  school: SchoolFixture;
  page: LedgerPage;
  service: ReturnType<typeof finance>;
};
async function world(work: (input: World) => Promise<void>): Promise<void> {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    await settleRegistrations(tx, [school.studentId]);
    const service = finance(tx, school.actorId);
    const page = await ledgerPage({ tx, service, contractId: school.contractId } as Scene);
    await work({ tx, school, page, service });
  });
}
/** Refused as in the app, where nothing of what was refused stays. */
async function refused(
  { tx, page }: World,
  { work, why }: { work: () => Promise<object>; why: RegExp },
): Promise<void> {
  await tx.$executeRaw`SAVEPOINT refused`;
  await assert.rejects(work(), why);
  await tx.$executeRaw`ROLLBACK TO SAVEPOINT refused`;
  await page.reload();
}

type Period = { start: string; end: string };
/** Agreed without a contract yet, on the student's page. */
async function waiting({ page }: World, period: Period): Promise<string> {
  const row: LedgerEnrollment = {
    id: randomUUID(),
    contractId: null,
    classes: [],
    agreed: false,
    ...period,
    endedOn: null,
    monthly: null,
    former: [],
    rules: [],
    risk: false,
    credits: [],
  };
  await page.save(
    { enrollments: [...page.ledger.enrollments, row], charges: page.ledger.charges },
    { sheet: { enrollmentId: row.id, agreedOn: TODAY } },
  );
  return row.id;
}
const lastChange = ({ page }: World): string => page.ledger.changes.at(-1)!.id;
const current = ({ page: { ledger }, school }: World): LedgerEnrollment =>
  ledger.enrollments.find(({ contractId }) => contractId === school.contractId)!;
const periodsOf = ({ enrollments }: StudentLedger): string[] =>
  enrollments.map(({ start, end }) => `${start} ${end}`).toSorted();

void test("postponing stops the period before the next enrollment, and the installments go on", async () => {
  await world(async (input) => {
    const { page, school, service, tx } = input;
    await waiting(input, { start: "2026-06-15", end: "2026-12-31" });
    const before = page.ledger;
    const [, second, , last] = school.installmentIds;
    const moved = postpone(page.ledger, { id: second!, due: "2026-05-10" })!;
    assert.equal(moved.end, "2026-06-14");
    // A page still open from before sends the end as the installments left it.
    await tx.$executeRaw`SAVEPOINT stale`;
    const enrollments = moved.ledger.enrollments.map((row) =>
      row.end === moved.end ? { ...row, end: "2026-08-01" } : row,
    );
    await page.save({ enrollments, charges: moved.ledger.charges });
    assert.equal(current(input).end, "2026-06-14");
    await tx.$executeRaw`ROLLBACK TO SAVEPOINT stale`;
    await page.reload();

    await page.save(moved.ledger);
    const contract = await tx.contract.findUniqueOrThrow({ where: { id: school.contractId } });
    assert.equal(contract.endsOn?.toISOString().slice(0, 10), "2026-06-14");
    const late = page.charge(last!);
    assert.deepEqual([late.due, late.enrollmentId], ["2026-07-10", current(input).id]);
    const overdue = async (): Promise<number> => {
      const now = new Date("2026-07-20T15:00:00Z");
      const { rows } = await service.listContracts({ page: 1, studentId: page.studentId, now });
      return rows[0]!.overdueTodayCents ?? 0;
    };
    const owed = await overdue();
    const change = lastChange(input);
    for (const end of [CURRENT_END, "2026-06-14"]) {
      await page.revert(change);
      assert.equal(current(input).end, end);
    }
    await page.receive({ id: last!, on: TODAY, cents: 30_000 });
    assert.equal(page.charge(last!).receipts.length, 1);
    assert.ok(owed - (await overdue()) >= 30_000);
    await page.revert(lastChange(input));
    await page.revert(change);
    assert.deepEqual(periodsOf(page.ledger), periodsOf(before));
    assert.deepEqual(page.ledger.charges, before.charges);
  });
});

async function endCurrent(input: World): Promise<string> {
  const { page } = input;
  const { id: enrollmentId, classes } = current(input);
  const chosen = classes.map(({ id }) => id);
  const leaving = leavingOn(page.ledger.details.openStays, { chosen, on: TODAY });
  const { ledger } = closeEnrollment(page.ledger, {
    enrollmentId,
    on: TODAY,
    overdue: "keep",
    coming: "cancel",
    fee: null,
    joined: null,
    leaving,
  });
  const charges = ledger.charges.map((row) => ({ ...row, extended: row.extended ?? null }));
  await page.save(
    { enrollments: ledger.enrollments, charges },
    { closing: { enrollmentId, reason: "DROPPED", on: TODAY, leaving } },
  );
  return lastChange(input);
}
const TAKEN =
  /A matrícula .+, de 01\/03\/2026 a 31\/12\/2026, já ocupa dias que voltariam para esta\. Nada mudou\. Antes, desfaça ou exclua essa matrícula, ou mude o início dela para depois de 01\/05\/2026\.$/u;

void test("an ending is not undone over an enrollment made since, until that one gives the days back", async () => {
  await world(async (input) => {
    const { page, tx } = input;
    const before = periodsOf(page.ledger);
    const ending = await endCurrent(input);
    const id = await waiting(input, { start: "2026-03-01", end: "2026-12-31" });
    const born = lastChange(input);
    await refused(input, { work: () => page.revert(ending), why: TAKEN });
    // Its start changed, both have place.
    await tx.$executeRaw`SAVEPOINT moved`;
    await tx.registration.update({ where: { id }, data: { startsOn: new Date("2026-05-02") } });
    await page.reload();
    await page.revert(ending);
    assert.deepEqual(periodsOf(page.ledger), [...before, "2026-05-02 2026-12-31"]);
    await tx.$executeRaw`ROLLBACK TO SAVEPOINT moved`;
    await page.reload();
    await page.revert(born);
    await page.revert(ending);
    assert.deepEqual(periodsOf(page.ledger), before);
  });
});

void test("two enrollments that already ran together before the ending can again", async () => {
  await world(async (input) => {
    const { page, tx } = input;
    await tx.registration.create({
      data: {
        studentId: page.studentId,
        createdAt: new Date("2026-01-02"),
        startsOn: new Date("2026-03-01"),
        endsOn: new Date("2026-12-31"),
      },
    });
    await page.reload();
    const before = periodsOf(page.ledger);
    await page.revert(await endCurrent(input));
    assert.deepEqual(periodsOf(page.ledger), before);
  });
});

void test("an ending from the older screen follows the same rule", async () => {
  await world(async (input) => {
    const { page, school, service } = input;
    const { contractId, enrollmentId } = school;
    const now = new Date(`${TODAY}T15:00:00Z`);
    const { version } = await service.previewTermination(contractId, now);
    await service.confirmTermination(
      {
        contractId,
        commandId: randomUUID(),
        version,
        feeCents: 0,
        retainedChargesCents: 0,
        dueDate: "2026-02-20",
        enrollmentIds: [enrollmentId],
        reason: "Saiu",
        acknowledged: true,
      },
      now,
    );
    await page.reload();
    await waiting(input, { start: "2026-03-01", end: "2026-12-31" });
    const undo = (): Promise<object> => service.undoTermination({ contractId }, now);
    await refused(input, { work: undo, why: TAKEN });
    await page.revert(lastChange(input));
    await undo();
    await page.reload();
    assert.equal(current(input).endedOn, null);
  });
});

type Asked = { studentId: string; start: string; months: number };
const contracted = (
  { service, school }: World,
  { studentId, start, months }: Asked,
): Promise<{ id: string }> =>
  service.createMonthlyContract({
    commandId: randomUUID(),
    studentId,
    payerId: school.payerId,
    agreedOn: TODAY,
    startsOn: start,
    durationMonths: months,
    firstDueDate: start,
    monthlyAmountCents: 30_000,
    books: [],
  });

void test("a contract from any screen takes no day of another enrollment", async () => {
  await world(async (input) => {
    const { page } = input;
    const { studentId } = page;
    await refused(input, {
      work: () => contracted(input, { studentId, start: CURRENT_END, months: 2 }),
      why: /A matrícula .+ vai até 01\/05\/2026\. A nova pode começar em 02\/05\/2026\. Para mudar a que já existe, edite-a\.$/u,
    });
    const next = await waiting(input, { start: "2026-08-01", end: "2027-02-01" });
    await refused(input, {
      work: () => contracted(input, { studentId, start: "2026-08-01", months: 3 }),
      why: /vai até 01\/02\/2027\. A nova pode começar em 02\/02\/2027\. Para pôr contrato na que já existe, use Combinar mensalidades nela, no financeiro do aluno\.$/u,
    });
    // The very period that was agreed is that enrollment getting its contract.
    const { id } = await contracted(input, { studentId, start: "2026-08-01", months: 6 });
    await contracted(input, { studentId, start: "2026-05-02", months: 2 });
    await page.reload();
    assert.equal(page.ledger.enrollments.length, 3);
    assert.equal(page.ledger.enrollments.find((row) => row.id === next)?.contractId, id);
  });
});

void test("whoever only has a class gets its contract in one step, whole or from today on", async () => {
  await world(async (input) => {
    const { tx, school, service } = input;
    const { stageId } = await tx.pedagogicalProgress.findFirstOrThrow({
      where: { enrollmentId: school.enrollmentId },
    });
    const entryDate = new Date("2026-01-05");
    for (const [start, months] of [
      ["2026-01-01", 12],
      [TODAY, 12],
      [TODAY, 2],
    ] as const) {
      const student = await tx.student.create({ data: { fullName: "Aluno Só Turma" } });
      await tx.enrollment.create({
        data: {
          studentId: student.id,
          classId: school.classId,
          entryDate,
          progressRecords: { create: { stageId, startDate: entryDate } },
        },
      });
      await settleRegistrations(tx, [student.id]);
      const { id } = await contracted(input, { studentId: student.id, start, months });
      const { enrollments } = await service.studentLedger({
        studentId: student.id,
        now: new Date(`${TODAY}T15:00:00Z`),
      });
      assert.equal(enrollments.length, 1);
      assert.deepEqual([enrollments[0]!.contractId, enrollments[0]!.classes.length], [id, 1]);
    }
  });
});
