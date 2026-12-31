import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db, type TransactionClient } from "@lazuli/db";
import { settleRegistrations } from "@lazuli/db/registrations";
import {
  closeEnrollment,
  leavingOn,
  removeEnrollment,
  stretched,
} from "@lazuli/domain/student-ledger";
import {
  saveStudentLedgerInputSchema,
  studentLedgerSchema,
  type LedgerCharge,
  type LedgerEnrollment,
  type LedgerSheet,
  type SaveStudentLedgerInput,
  type StudentLedger,
} from "@lazuli/validators";
import { finance, readContractDraftTerms } from "../../src/finance/index.js";
import { ledgerPage, newCharge, type LedgerPage } from "../support/ledger-scenario.js";
import { now, type Scene } from "../support/restructure-scenario.js";
import {
  markAttendance,
  rolledBack,
  siblingsFixture,
  type SchoolFixture,
} from "../support/termination-fixture.js";

const TODAY = "2026-01-30";
/** The enrollment of the fixture. */
const CURRENT_START = "2026-01-01";
const CURRENT_END = "2026-05-01";
const NEXT_START = "2026-07-01";
const NEXT_END = "2026-12-31";
void after(() => db.$disconnect());

type World = {
  tx: TransactionClient;
  school: SchoolFixture;
  page: LedgerPage;
  /** Two books of the catalog, one after the other. */
  stages: [string, string];
  nextClassId: string;
};
async function world(work: (input: World) => Promise<void>, fresh = false): Promise<void> {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    const progress = await tx.pedagogicalProgress.findFirstOrThrow({
      where: { enrollmentId: school.enrollmentId },
      include: { stage: true },
    });
    const { trackId } = progress.stage;
    const second = await tx.stage.create({
      data: { trackId, name: "Second book", internalCode: "T2", sequence: 2 },
    });
    const third = await tx.stage.create({
      data: { trackId, name: "Third book", internalCode: "T3", sequence: 3 },
    });
    const period = await tx.period.create({
      data: {
        name: `Fixture ${randomUUID().slice(0, 8)}`,
        startDate: new Date(NEXT_START),
        endDate: new Date(NEXT_END),
      },
    });
    const next = await tx.class.create({
      data: {
        capacity: 8,
        format: "IN_PERSON",
        internalCode: `Next ${randomUUID().slice(0, 8)}`,
        portalClassName: "Turma do semestre que vem",
        scheduleType: "PERSONALIZED",
        semesterId: period.id,
        teacherId: school.actorId,
        year: 2026,
      },
    });
    const student = fresh
      ? await tx.student.create({ data: { fullName: "Aluno Novo", status: "INACTIVE" } })
      : null;
    await settleRegistrations(tx, [school.studentId]);
    const service = finance(tx, school.actorId);
    const page = await ledgerPage(
      { tx, service, contractId: school.contractId } as Scene,
      student?.id,
    );
    await work({ tx, school, page, stages: [second.id, third.id], nextClassId: next.id });
  });
}

/** What the school of the fixture asks for a book. */
const seenPriceCents = 100;
const TERMS = { lateFee: 500, interest: 580, punctuality: 1_450, discount: 1_000 };
function enrollment(change: Partial<LedgerEnrollment> = {}): LedgerEnrollment {
  return {
    id: randomUUID(),
    contractId: randomUUID(),
    classes: [],
    agreed: true,
    start: "2026-01-10",
    end: "2026-06-30",
    endedOn: null,
    monthly: 30_000,
    former: [],
    rules: [{ from: null, terms: TERMS }],
    risk: false,
    credits: [],
    ...change,
  };
}
const withoutContract = { contractId: null, agreed: false, monthly: null, rules: [] };
const monthsOf = (row: LedgerEnrollment, dues: string[]): LedgerCharge[] =>
  dues.map((due) =>
    newCharge({ kind: "TUITION", description: "", enrollmentId: row.id, due, cents: 30_000 }),
  );
const feeOf = (row: LedgerEnrollment, due: string): LedgerCharge =>
  newCharge({
    kind: "ENROLLMENT_FEE",
    description: "Taxa de matrícula",
    enrollmentId: row.id,
    due,
    cents: 12_000,
  });
const bookOf = (
  row: LedgerEnrollment,
  { description, due }: { description: string; due: string },
): LedgerCharge =>
  newCharge({ kind: "MATERIAL", description, enrollmentId: row.id, due, cents: 20_000 });
const byId = (rows: LedgerCharge[]): LedgerCharge[] =>
  rows.toSorted((left, right) => left.id.localeCompare(right.id));

type Sent = {
  row: LedgerEnrollment;
  charges?: LedgerCharge[];
  sheet?: Partial<LedgerSheet>;
  extra?: Parameters<LedgerPage["save"]>[1];
  from?: Pick<StudentLedger, "enrollments" | "charges">;
};
const saved = async (
  { page }: World,
  { row, charges = [], sheet, extra, from }: Sent,
): Promise<StudentLedger> => {
  const base = from ?? page.ledger;
  return page.save(
    { enrollments: [...base.enrollments, row], charges: [...base.charges, ...charges] },
    { ...extra, sheet: { enrollmentId: row.id, agreedOn: TODAY, ...sheet } },
  );
};
type Seen = Pick<StudentLedger, "enrollments" | "charges" | "balances" | "unlinkedClasses">;
const seen = ({ enrollments, charges, balances, unlinkedClasses }: StudentLedger): Seen => ({
  enrollments,
  charges,
  balances,
  unlinkedClasses,
});
/** What the student has outside the charges, from the tables themselves. */
async function around({ tx, page: { studentId } }: World): Promise<object> {
  const own = { where: { studentId }, orderBy: { id: "asc" } } as const;
  const { status } = await tx.student.findUniqueOrThrow({ where: { id: studentId } });
  return {
    status,
    contracts: await tx.contract.findMany({ ...own, select: { id: true, terminatedAt: true } }),
    registrations: await tx.registration.findMany({
      ...own,
      select: { id: true, risk: true, endedOn: true, backfillReason: true },
    }),
    links: await tx.registrationEnrollment.findMany({
      where: { registration: { studentId, deletedAt: null } },
      select: { registrationId: true, enrollmentId: true, backfillReason: true },
      orderBy: [{ registrationId: "asc" }, { enrollmentId: "asc" }],
    }),
    classes: await tx.enrollment.findMany({
      ...own,
      select: { id: true, exitDate: true, exitReason: true },
    }),
    progress: await tx.pedagogicalProgress.findMany({
      where: { enrollment: { studentId } },
      select: { enrollmentId: true, stageId: true, startDate: true, endDate: true },
      orderBy: [{ enrollmentId: "asc" }, { startDate: "asc" }],
    }),
    scheduled: await tx.enrollmentAction.count({
      where: { enrollment: { studentId }, status: "SCHEDULED" },
    }),
    placements: await tx.semesterPlacement.count({ where: { studentId } }),
  };
}

/** One change of the history: it goes away whole and comes back whole, more than once. */
async function assertOneChange(
  input: World,
  before: { ledger: StudentLedger; around: object },
): Promise<void> {
  const { page } = input;
  const written = { ledger: page.ledger, around: await around(input) };
  assert.equal(page.ledger.changes.length, before.ledger.changes.length + 1);
  const changeId = page.ledger.changes.at(-1)!.id;
  for (let turn = 0; turn < 2; turn += 1) {
    await page.revert(changeId);
    assert.deepEqual(seen(page.ledger), seen(before.ledger));
    assert.deepEqual(await around(input), before.around);
    await page.revert(changeId);
    assert.deepEqual(seen(page.ledger), seen(written.ledger));
    assert.deepEqual(await around(input), written.around);
    assert.deepEqual(page.ledger.details.order, written.ledger.details.order);
  }
}
const snapshot = async (input: World): Promise<{ ledger: StudentLedger; around: object }> => ({
  ledger: input.page.ledger,
  around: await around(input),
});

void test("a new enrollment is saved whole: period, class, contract, books, fee and money", async () => {
  await world(async (input) => {
    const { page, tx, school, stages } = input;
    const before = await snapshot(input);
    const stayId = randomUUID();
    const row = enrollment({
      classes: [
        {
          id: stayId,
          classId: school.classId,
          name: page.ledger.classes.find(({ id }) => id === school.classId)!.name,
          from: "2026-01-12",
          to: null,
        },
      ],
    });
    const tuitions = monthsOf(row, ["2026-01-10", "2026-02-10", "2026-03-10"]);
    const receipt = { id: randomUUID(), on: "2026-01-10", cents: 27_550, method: "PIX" };
    const nothing = { lateFee: 0, interest: 0, forgiven: 0, excess: 0, pending: 0 };
    tuitions[0] = {
      ...tuitions[0]!,
      receipts: [receipt],
      settled: { ...nothing, punctual: 1_450 },
    };
    const fee = feeOf(row, "2026-02-05");
    const books = [
      bookOf(row, { description: "Second book", due: "2026-02-10" }),
      bookOf(row, { description: "Second book", due: "2026-03-10" }),
      bookOf(row, { description: "Third book", due: "2026-04-10" }),
    ];
    const order = [books[2]!.id, fee.id, books[0]!.id, books[1]!.id];
    const wanted = [...tuitions, fee, ...books];
    const ledger = await saved(input, {
      row,
      charges: wanted,
      sheet: { stages: [{ stayId, stageId: stages[0] }], order },
      extra: {
        payerId: school.payerId,
        books: [
          { seenPriceCents, stageIds: [stages[0]], chargeIds: [books[0]!.id, books[1]!.id] },
          { seenPriceCents, stageIds: [stages[1]], chargeIds: [books[2]!.id] },
        ],
      },
    });
    assert.deepEqual(ledger.enrollments, [row]);
    assert.deepEqual(byId(ledger.charges), byId(wanted));
    assert.deepEqual(ledger.details.order, { [row.id]: order });
    const contract = await tx.contract.findUniqueOrThrow({
      where: { id: row.contractId! },
      include: { plannedBooks: { orderBy: { semester: "asc" } } },
    });
    assert.equal(contract.registrationId, row.id);
    assert.equal(contract.fixedDiscountCents, 1_000);
    assert.equal(Number(contract.interestRatePctMonthly), 2);
    assert.equal(Number(contract.punctualityDiscountPct), 5);
    assert.deepEqual(
      contract.plannedBooks.map(({ stageId }) => stageId),
      stages,
    );
    // The discount is in each charge, so every other screen asks for the same amount.
    const discounts = await tx.installmentAdjustment.findMany({
      where: { installmentId: { in: tuitions.map(({ id }) => id) }, role: "FIXED_DISCOUNT" },
    });
    assert.deepEqual(
      discounts.map(({ amountCents }) => amountCents),
      [-1_000, -1_000, -1_000],
    );
    assert.equal(ledger.details.status, "ACTIVE");
    await assertOneChange(input, before);
  }, true);
});

void test("no part is required: a period alone, a free book, and a full scholarship", async () => {
  await world(async (input) => {
    const { page, stages, school, tx } = input;
    const before = await snapshot(input);
    const alone = enrollment(withoutContract);
    await saved(input, {
      row: alone,
      extra: {
        payerId: school.payerId,
        books: [
          {
            seenPriceCents,
            stageIds: [stages[0]],
            chargeIds: [],
            enrollmentId: alone.id,
            scholarshipAgreement: "Presente da escola",
          },
        ],
      },
    });
    assert.deepEqual(page.ledger.enrollments, [alone]);
    await assertOneChange(input, before);
    const free = enrollment({
      start: "2026-07-01",
      end: "2026-12-31",
      monthly: null,
      rules: [
        { from: null, terms: { lateFee: null, interest: null, punctuality: null, discount: null } },
      ],
    });
    const middle = await snapshot(input);
    await saved(input, {
      row: free,
      sheet: { scholarship: { pct: 100, monthly: 30_000 } },
      extra: { payerId: school.payerId },
    });
    const { scholarshipPct } = page.ledger.details.contracts[free.id]!;
    assert.equal(scholarshipPct, 100);
    assert.equal(await tx.contract.count({ where: { id: free.contractId! } }), 1);
    await assertOneChange(input, middle);
  }, true);
});

void test("a tuition past the end of a full scholarship moves the end, and undoing brings it back", async () => {
  await world(async (input) => {
    const { page, school, tx } = input;
    const none = { lateFee: null, interest: null, punctuality: null, discount: null };
    const row = enrollment({ monthly: null, rules: [{ from: null, terms: none }] });
    await saved(input, {
      row,
      sheet: { scholarship: { pct: 100, monthly: 30_000 } },
      extra: { payerId: school.payerId },
    });
    const before = await snapshot(input);
    const ends = async (): Promise<(string | undefined)[]> => {
      const select = { endsOn: true, registration: { select: { endsOn: true } } } as const;
      const { endsOn, registration } = await tx.contract.findUniqueOrThrow({
        where: { id: row.contractId! },
        select,
      });
      return [endsOn, registration?.endsOn].map((day) => day?.toISOString().slice(0, 10));
    };
    const { enrollments, charges } = page.ledger;
    const late = newCharge({
      kind: "TUITION",
      description: "",
      enrollmentId: row.id,
      due: "2026-08-10",
      cents: 5_000,
    });
    await page.save(stretched({ enrollments, charges: [...charges, late] }, row.id));
    assert.deepEqual(await ends(), ["2026-08-10", "2026-08-10"]);
    // Still a full scholarship for the page, with a tuition over it.
    assert.equal(page.ledger.details.contracts[row.id]!.scholarshipPct, 100);
    await assertOneChange(input, before);
    await page.revert(page.ledger.changes.at(-1)!.id);
    assert.deepEqual(await ends(), ["2026-06-30", "2026-06-30"]);
  }, true);
});

/** The enrollment of the fixture, renewed for the next semester in another class. */
async function renewal(input: World, move = true): Promise<Sent & { stayId: string }> {
  const { tx, school, page, nextClassId } = input;
  const progress = await tx.pedagogicalProgress.findFirstOrThrow({
    where: { enrollmentId: school.enrollmentId },
  });
  const stayId = randomUUID();
  const row = enrollment({
    start: NEXT_START,
    end: NEXT_END,
    risk: true,
    classes: [
      {
        id: stayId,
        classId: nextClassId,
        name: "Turma do semestre que vem",
        from: NEXT_START,
        to: null,
      },
    ],
  });
  return {
    stayId,
    row,
    charges: [...monthsOf(row, ["2026-07-10", "2026-08-10"]), feeOf(row, "2026-07-05")],
    sheet: {
      renews: page.ledger.enrollments[0]!.id,
      ...(move && {
        move: {
          sourceProgressId: progress.id,
          kind: "ADVANCE",
          target: { classId: nextClassId },
          effectiveDate: NEXT_START,
        },
      }),
    },
  };
}

void test("renewing keeps the enrollment of today and does all that Renovar did", async () => {
  await world(async (input) => {
    const { page, tx, school, stages } = input;
    const before = await snapshot(input);
    const sent = await renewal(input);
    const ledger = await saved(input, sent);
    const [prior, next] = ledger.enrollments;
    assert.deepEqual(prior, before.ledger.enrollments[0]);
    assert.deepEqual(next, sent.row);
    const contract = await tx.contract.findUniqueOrThrow({ where: { id: sent.row.contractId! } });
    assert.equal(contract.renewedFromId, school.contractId);
    const stay = await tx.enrollment.findUniqueOrThrow({
      where: { id: sent.stayId },
      include: { progressRecords: true, actions: true },
    });
    assert.equal(stay.progressRecords[0]!.stageId, stages[0]);
    assert.equal(stay.actions[0]!.sourceEnrollmentId, school.enrollmentId);
    const placement = await tx.semesterPlacement.findFirstOrThrow({
      where: { studentId: school.studentId },
    });
    assert.equal(placement.enrollmentId, sent.stayId);
    assert.ok(placement.confirmedAt);
    await assertOneChange(input, before);
    assert.equal(page.ledger.enrollments[1]!.risk, true);
    const again = await renewal(input);
    await assert.rejects(saved(input, { ...again, row: { ...again.row, classes: [] } }), {
      message: /já foi renovada/,
    });
  });
});

void test("a contract from before enrollments existed is renewed all the same", async () => {
  await world(async (input) => {
    const { page, tx, school } = input;
    const { studentId, contractId } = school;
    await tx.contract.updateMany({ where: { studentId }, data: { registrationId: null } });
    await tx.registrationEnrollment.deleteMany({ where: { registration: { studentId } } });
    await tx.registration.deleteMany({ where: { studentId } });
    const before = page.ledger;
    const sent = await renewal(input);
    const written = await saved(input, sent);
    const row = await tx.registration.findUniqueOrThrow({ where: { id: sent.row.id } });
    assert.equal(row.renewedFromId, contractId);
    const changeId = written.changes.at(-1)!.id;
    await page.revert(changeId);
    assert.deepEqual(seen(page.ledger), seen(before));
    // The old contract keeps the enrollment it was given, the same the deploy script gives it.
    const kept = await tx.registration.findMany({ where: { studentId } });
    assert.deepEqual(
      kept.map(({ id, backfillReason }) => [id, backfillReason]),
      [[contractId, "CONTRACT"]],
    );
    await page.revert(changeId);
    assert.deepEqual(seen(page.ledger), seen(written));
  });
});

void test("the open proposal of the class formation is confirmed and opens again", async () => {
  await world(async (input) => {
    const { tx, school, stages, nextClassId } = input;
    const next = await tx.class.findUniqueOrThrow({ where: { id: nextClassId } });
    const progress = await tx.pedagogicalProgress.findFirstOrThrow({
      where: { enrollmentId: school.enrollmentId },
      include: { stage: true },
    });
    const { id } = await tx.semesterPlacement.create({
      data: {
        semesterId: next.semesterId,
        studentId: school.studentId,
        trackId: progress.stage.trackId,
        stageId: stages[0],
        mode: "ADVANCE",
        sourceEnrollmentId: school.enrollmentId,
        sourceProgressId: progress.id,
        effectiveDate: new Date(NEXT_START),
        recordedById: school.actorId,
      },
    });
    const confirmed = async (): Promise<boolean> => {
      const { confirmedAt } = await tx.semesterPlacement.findUniqueOrThrow({ where: { id } });
      return confirmedAt !== null;
    };
    const before = await snapshot(input);
    const sent = await renewal(input, false);
    const row = { ...sent.row, classes: [] };
    await saved(input, { ...sent, row });
    assert.equal(await confirmed(), true);
    await assertOneChange(input, before);
    assert.equal(await confirmed(), true);
    await input.page.revert(input.page.ledger.changes.at(-1)!.id);
    assert.equal(await confirmed(), false);
  });
});

void test("renewing can end the enrollment of today in the same save", async () => {
  await world(async (input) => {
    const { page, school, stages } = input;
    const before = await snapshot(input);
    const [prior] = page.ledger.enrollments;
    const leaving = leavingOn(page.ledger.details.openStays, {
      chosen: prior!.classes.map(({ id }) => id),
      on: TODAY,
    });
    const { ledger: closed } = closeEnrollment(page.ledger, {
      enrollmentId: prior!.id,
      on: TODAY,
      overdue: "keep",
      coming: "cancel",
      fee: null,
      joined: null,
      leaving,
    });
    const stayId = randomUUID();
    const row = enrollment({
      start: TODAY,
      classes: [
        {
          id: stayId,
          classId: school.classId,
          name: prior!.classes[0]!.name,
          from: TODAY,
          to: null,
        },
      ],
    });
    await saved(input, {
      row,
      charges: monthsOf(row, ["2026-02-10"]),
      sheet: { renews: prior!.id, stages: [{ stayId, stageId: stages[0] }] },
      from: {
        enrollments: closed.enrollments,
        charges: closed.charges.map((charge) => ({ ...charge, extended: charge.extended ?? null })),
      },
      extra: {
        closing: { enrollmentId: prior!.id, reason: "COMPLETED", on: TODAY, leaving },
      },
    });
    const [ended, next] = page.ledger.enrollments;
    assert.equal(ended!.endedOn, TODAY);
    assert.deepEqual(next, row);
    assert.equal(page.ledger.details.status, "ACTIVE");
    await assertOneChange(input, before);
  });
});

void test("a class still being planned waits in the formation, and goes back", async () => {
  await world(async (input) => {
    const { tx, school, nextClassId, stages } = input;
    const { semesterId } = await tx.class.findUniqueOrThrow({ where: { id: nextClassId } });
    const plan = await tx.semesterClassPlan.create({
      data: {
        semesterId,
        name: "Turma planejada",
        scheduleType: "PERSONALIZED",
        format: "IN_PERSON",
        teacherId: school.actorId,
        slots: [],
        recordedById: school.actorId,
      },
    });
    const before = await snapshot(input);
    const sent = await renewal(input);
    const move = { ...sent.sheet!.move!, target: { planId: plan.id } };
    await saved(input, {
      ...sent,
      row: { ...sent.row, classes: [] },
      sheet: { ...sent.sheet, move },
    });
    const { planId, stageId, enrollmentId } = await tx.semesterPlacement.findFirstOrThrow({
      where: { studentId: school.studentId },
    });
    assert.deepEqual([planId, stageId, enrollmentId], [plan.id, stages[0], null]);
    await assertOneChange(input, before);
  });
});

void test("going on in the same personal class only changes the stage", async () => {
  await world(async (input) => {
    const { tx, school, stages, page } = input;
    const before = await snapshot(input);
    const sent = await renewal(input);
    const target = { classId: school.classId };
    await saved(input, {
      ...sent,
      row: { ...sent.row, classes: [] },
      sheet: { ...sent.sheet, move: { ...sent.sheet!.move!, target, effectiveDate: TODAY } },
    });
    const open = await tx.pedagogicalProgress.findFirstOrThrow({
      where: { enrollmentId: school.enrollmentId, endDate: null },
    });
    assert.equal(open.stageId, stages[0]);
    assert.deepEqual(page.ledger.enrollments[0], before.ledger.enrollments[0]);
    await assertOneChange(input, before);
  });
});

void test("two enrollments at the same time are refused, by a single day too, and the past still enters", async () => {
  await world(async (input) => {
    const { page } = input;
    const before = await snapshot(input);
    const [current] = page.ledger.enrollments;
    assert.deepEqual([current!.start, current!.end], [CURRENT_START, CURRENT_END]);
    const refused = async (period: { start: string; end: string }, why: RegExp): Promise<void> => {
      const row = enrollment(period);
      await assert.rejects(saved(input, { row, charges: monthsOf(row, [period.end]) }), {
        code: "BAD_REQUEST",
        message: why,
      });
      await page.reload();
      assert.deepEqual(seen(page.ledger), seen(before.ledger));
      assert.deepEqual(await around(input), before.around);
    };
    const later =
      /^A matrícula .+ vai até 01\/05\/2026\. A nova pode começar em 02\/05\/2026\. Para mudar a que já existe, edite-a\.$/u;
    await refused({ start: "2026-02-01", end: "2026-06-30" }, later);
    await refused({ start: CURRENT_END, end: "2026-10-30" }, later);
    await refused(
      { start: "2025-07-01", end: CURRENT_START },
      /A nova pode começar em 02\/05\/2026 ou terminar até 31\/12\/2025\./u,
    );
    for (const period of [
      { start: "2025-07-01", end: "2025-12-31" },
      { start: "2026-05-02", end: "2026-10-30" },
    ]) {
      const known = await snapshot(input);
      const row = enrollment(period);
      await saved(input, { row, charges: monthsOf(row, [period.end]) });
      await assertOneChange(input, known);
    }
    assert.equal(page.ledger.enrollments.length, 3);
  });
});

void test("a wrong record between two leaves, and its attended class comes back to it when undone", async () => {
  await world(async (input) => {
    const { tx, page, school } = input;
    const { classId, enrollmentId } = school;
    await markAttendance(tx, { classId, enrollmentId, date: "2026-01-20", status: "PRESENT" });
    await page.reload();
    const [wrong] = page.ledger.enrollments;
    const row = enrollment({ start: "2026-05-02" });
    await saved(input, { row, charges: monthsOf(row, ["2026-05-15"]) });
    // From when two could be at the same time: the page held the class where it was shown.
    const startsOn = new Date("2026-02-01");
    await tx.registration.update({ where: { id: row.id }, data: { startsOn } });
    await tx.contract.update({ where: { id: row.contractId! }, data: { startsOn } });
    await tx.registrationEnrollment.update({
      where: { registrationId_enrollmentId: { registrationId: wrong!.id, enrollmentId } },
      data: { backfillReason: null },
    });
    await settleRegistrations(tx, [page.studentId]);
    await page.reload();
    assert.deepEqual(
      page.ledger.enrollments.map(({ id, start, classes }) => [id, start, classes.length]),
      [
        [wrong!.id, CURRENT_START, 1],
        [row.id, "2026-02-01", 0],
      ],
    );
    const before = await snapshot(input);
    const { enrollments, charges } = removeEnrollment(page.ledger, { enrollmentId: wrong!.id });
    await page.save(
      { enrollments, charges },
      {
        closing: { enrollmentId: wrong!.id, reason: "MISTAKE", on: TODAY, leaving: [] },
      },
    );
    const kept = await tx.enrollment.findUniqueOrThrow({ where: { id: enrollmentId } });
    assert.deepEqual([kept.deletedAt, kept.exitDate], [null, null]);
    await assertOneChange(input, before);
  });
});

for (const { why, terms, monthly = 30_000, scholarship } of [
  {
    why: /desconto de R\$\s300,01 é maior que o valor de R\$\s300,00/u,
    terms: { discount: 30_001 },
  },
  {
    why: /desconto fixo de R\$\s10,00 com o desconto em dia de R\$\s295,00 passa/u,
    terms: { punctuality: 29_500 },
  },
  {
    why: /juros de R\$\s9\.999\.999,99 por mês .* Diminua os juros/u,
    terms: { interest: 999_999_999 },
  },
  {
    why: /não sobra nada da mensalidade/u,
    terms: { lateFee: 0, interest: null, punctuality: null, discount: null },
    monthly: null,
    scholarship: { pct: 99.9, monthly: 100 },
  },
])
  void test(`a contract the books cannot hold is refused in words: ${why.source}`, async () => {
    await world(async (input) => {
      const rules = [{ from: null, terms: { ...TERMS, ...terms } }];
      const row = enrollment({ start: "2026-05-02", monthly, rules });
      await assert.rejects(saved(input, { row, sheet: { ...(scholarship && { scholarship }) } }), {
        code: "BAD_REQUEST",
        message: why,
      });
    });
  });

void test("a fixed discount of the whole tuition is saved with the other terms", async () => {
  await world(async (input) => {
    const before = await snapshot(input);
    const rules = [{ from: null, terms: { ...TERMS, discount: 30_000 } }];
    const row = enrollment({ start: "2026-05-02", rules });
    await saved(input, { row, charges: monthsOf(row, ["2026-05-10"]) });
    const charge = input.page.ledger.charges.find((one) => one.enrollmentId === row.id);
    assert.equal(input.page.ledger.balances[charge!.id], 0);
    await assertOneChange(input, before);
  });
});

void test("a double click saves once, and a second screen is refused", async () => {
  await world(async (input) => {
    const { tx, page, school } = input;
    const row = enrollment({ start: NEXT_START, end: NEXT_END });
    const service = finance(tx, school.actorId);
    const request = (id: LedgerEnrollment, commandId: string): SaveStudentLedgerInput =>
      saveStudentLedgerInputSchema.parse({
        commandId,
        text: "Matrícula nova",
        studentId: page.studentId,
        version: page.ledger.version,
        enrollments: { put: [id], remove: [] },
        charges: { put: monthsOf(id, ["2026-07-10"]), remove: [] },
        sheet: { enrollmentId: id.id, agreedOn: TODAY },
      });
    const click = request(row, randomUUID());
    const by = { actorName: "Financeiro", now };
    const first = studentLedgerSchema.parse(await service.saveStudentLedger(click, by));
    const second = studentLedgerSchema.parse(await service.saveStudentLedger(click, by));
    assert.deepEqual(second, first);
    // An answer that never came is asked for by the same command.
    assert.deepEqual(
      await service.studentLedgerCommand({ studentId: page.studentId, commandId: click.commandId }),
      { saved: true },
    );
    const other = request(enrollment({ start: NEXT_START, end: NEXT_END }), randomUUID());
    await assert.rejects(service.saveStudentLedger(other, by), { message: /outra tela/ });
    assert.equal(await tx.contract.count({ where: { studentId: page.studentId } }), 2);
  });
});

void test("what came after stands in the way of undoing, and says what to do", async () => {
  await world(async (input) => {
    const { tx, page, school, stages } = input;
    const stayId = randomUUID();
    const name = page.ledger.classes.find(({ id }) => id === school.classId)!.name;
    const row = enrollment({
      classes: [{ id: stayId, classId: school.classId, name, from: "2026-01-12", to: null }],
    });
    await saved(input, {
      row,
      sheet: { stages: [{ stayId, stageId: stages[0] }] },
      extra: { payerId: school.payerId },
    });
    const { classId } = school;
    await markAttendance(tx, {
      classId,
      enrollmentId: stayId,
      date: "2026-01-20",
      status: "PRESENT",
    });
    await page.reload();
    await assert.rejects(page.revert(page.ledger.changes.at(-1)!.id), {
      message: /Já há registros.*Encerre a matrícula/,
    });
  }, true);
  await world(async (input) => {
    const { page, school, stages } = input;
    const row = enrollment();
    await saved(input, { row, extra: { payerId: school.payerId } });
    const changeId = page.ledger.changes.at(-1)!.id;
    const { enrollments, charges } = page.ledger;
    await page.save({ enrollments, charges: [...charges, ...monthsOf(row, ["2026-03-10"])] });
    await assert.rejects(page.revert(changeId), { message: /recebeu cobranças ou livros depois/ });
    await page.revert(page.ledger.changes.at(-1)!.id);
    const gift = {
      seenPriceCents,
      stageIds: [stages[0]],
      chargeIds: [],
      enrollmentId: row.id,
      scholarshipAgreement: "Presente da escola",
    };
    await page.save(page.ledger, { books: [gift] });
    await assert.rejects(page.revert(changeId), { message: /recebeu cobranças ou livros depois/ });
    await page.revert(changeId, "SINCE");
    assert.deepEqual(page.ledger.enrollments, []);
  }, true);
});

void test("a class of the past is written with both its days", async () => {
  await world(async (input) => {
    const { page, tx, school, stages, nextClassId } = input;
    const before = await snapshot(input);
    const [old, current] = [randomUUID(), randomUUID()];
    await tx.class.update({ where: { id: nextClassId }, data: { status: "ARCHIVED" } });
    const name = page.ledger.classes.find(({ id }) => id === school.classId)!.name;
    const row = enrollment({
      classes: [
        {
          id: old,
          classId: nextClassId,
          name: "Turma do semestre que vem",
          from: "2026-01-12",
          to: "2026-01-20",
        },
        { id: current, classId: school.classId, name, from: "2026-01-20", to: null },
      ],
    });
    await saved(input, {
      row,
      sheet: {
        stages: [
          { stayId: old, stageId: stages[0] },
          { stayId: current, stageId: stages[0] },
        ],
      },
      extra: { payerId: school.payerId },
    });
    assert.deepEqual(page.ledger.enrollments, [row]);
    await assertOneChange(input, before);
  }, true);
});

void test("the printed contract asks for the same amounts as the sheet", async () => {
  await world(async (input) => {
    const { page, tx, school, stages } = input;
    const row = enrollment();
    const tuitions = monthsOf(row, ["2026-02-10", "2026-03-10", "2026-04-10"]);
    const fees = [feeOf(row, "2026-02-05"), feeOf(row, "2026-03-05")];
    const book = bookOf(row, { description: "Second book", due: "2026-02-10" });
    const books = [
      book,
      { ...bookOf(row, { description: "Second book", due: "2026-03-10" }), cents: 15_000 },
    ];
    await saved(input, {
      row,
      charges: [...tuitions, ...fees, ...books],
      extra: {
        payerId: school.payerId,
        books: [{ seenPriceCents, stageIds: [stages[0]], chargeIds: books.map(({ id }) => id) }],
      },
    });
    const printed = async (): Promise<Awaited<ReturnType<typeof readContractDraftTerms>>> =>
      readContractDraftTerms(tx, {
        studentId: page.studentId,
        contractId: row.contractId!,
        now,
      });
    const terms = await printed();
    assert.equal(terms.nominalMonthlyCents, 30_000);
    assert.equal(terms.fixedDiscountCents, 1_000);
    // 300 less the fixed 10 is 290, and 5% less of that when paid on time.
    assert.equal(terms.onTimeMonthlyCents, 27_550);
    assert.deepEqual(terms.tuitionInstallmentsCents, [29_000, 29_000, 29_000]);
    assert.equal(terms.enrollmentFeeCents, 24_000);
    assert.deepEqual(terms.materialInstallmentsCents, [20_000, 15_000]);
    await page.change(tuitions[2]!.id, { canceled: true });
    await page.change(fees[1]!.id, { canceled: true });
    await page.change(tuitions[1]!.id, { own: { discount: 5_000 }, discountTitle: "Acerto" });
    const changed = await printed();
    assert.deepEqual(changed.tuitionInstallmentsCents, [29_000, 25_000]);
    assert.equal(changed.enrollmentFeeCents, 12_000);
  }, true);
});

void test("a course agreed by its total keeps each installment, the cents of its terms and the clause", async () => {
  await world(async (input) => {
    const { page, tx, school } = input;
    const before = await snapshot(input);
    const amounts = [40_001, 25_000, 25_000];
    const row = enrollment({
      // The average installment, rounded down.
      monthly: 30_000,
      byTotal: true,
      rules: [
        { from: null, terms: { lateFee: 500, interest: 333, punctuality: 2_507, discount: null } },
      ],
    });
    const tuitions = monthsOf(row, ["2026-02-10", "2026-03-10", "2026-04-20"]).map(
      (charge, index) => ({ ...charge, cents: amounts[index]! }),
    );
    await saved(input, { row, charges: tuitions, extra: { payerId: school.payerId } });
    const contract = await tx.contract.findUniqueOrThrow({ where: { id: row.contractId! } });
    assert.deepEqual([contract.pricedByTotal, contract.monthlyAmountCents], [true, 30_000]);
    const known = page.ledger.enrollments.find(({ id }) => id === row.id);
    assert.equal(known?.byTotal, true);
    // The percentages are over other amounts, and each installment still gives the same cents.
    assert.deepEqual(known?.rules, row.rules);
    const own = page.ledger.charges.filter(({ enrollmentId }) => enrollmentId === row.id);
    assert.deepEqual(
      own.map(({ cents }) => cents),
      amounts,
    );
    assert.ok(own.every((charge) => Object.keys(charge.own).length === 0));
    await assertOneChange(input, before);
    const terms = await readContractDraftTerms(tx, {
      studentId: page.studentId,
      contractId: row.contractId!,
      now,
    });
    assert.deepEqual(terms.tuitionSchedule, [
      { dueDate: "2026-02-10", cents: 40_001 },
      { dueDate: "2026-03-10", cents: 25_000 },
      { dueDate: "2026-04-20", cents: 25_000 },
    ]);
    assert.equal(terms.nominalMonthlyCents! - terms.onTimeMonthlyCents!, 2_507);
  }, true);
});

void test("a contract that nobody agreed by the total never says so", async () => {
  await world(async (input) => {
    const { page, tx, school } = input;
    const row = enrollment();
    const tuitions = monthsOf(row, ["2026-02-10", "2026-03-10"]);
    tuitions[0] = { ...tuitions[0]!, cents: 45_000 };
    await saved(input, { row, charges: tuitions, extra: { payerId: school.payerId } });
    // As the version before writes it, without the new column.
    const [old] = await tx.$queryRaw<{ byTotal: boolean }[]>`
      insert into "Contract" (id, updated_at, payer_id, student_id)
      values (gen_random_uuid(), now(), ${school.payerId}::uuid, ${page.studentId}::uuid)
      returning priced_by_total as "byTotal"`;
    assert.equal(old?.byTotal, false);
    assert.ok(page.ledger.enrollments.every((known) => !("byTotal" in known)));
    const terms = await readContractDraftTerms(tx, {
      studentId: page.studentId,
      contractId: row.contractId!,
      now,
    });
    assert.equal("tuitionSchedule" in terms, false);
  }, true);
});

void test("the printed contract of a scholarship starts from what is charged", async () => {
  await world(async (input) => {
    const { page, tx, school } = input;
    const row = enrollment();
    await saved(input, {
      row,
      charges: monthsOf(row, ["2026-02-10"]),
      sheet: { scholarship: { pct: 50, monthly: 60_000, agreement: "Convênio" } },
      extra: { payerId: school.payerId },
    });
    const terms = await readContractDraftTerms(tx, {
      studentId: page.studentId,
      contractId: row.contractId!,
      now,
    });
    assert.deepEqual(
      [terms.nominalMonthlyCents, terms.onTimeMonthlyCents, terms.tuitionInstallmentsCents],
      [30_000, 27_550, [29_000]],
    );
  }, true);
});

void test("a class outside the period is refused, and one on its last day comes back", async () => {
  await world(async (input) => {
    const { page, school } = input;
    const before = await snapshot(input);
    const name = page.ledger.classes.find(({ id }) => id === school.classId)!.name;
    const entering = (from: string): Sent => {
      const stayId = randomUUID();
      const { stages } = input;
      return {
        row: enrollment({
          ...withoutContract,
          classes: [{ id: stayId, classId: school.classId, name, from, to: null }],
        }),
        sheet: { stages: [{ stayId, stageId: stages[0] }] },
      };
    };
    await assert.rejects(saved(input, entering("2026-08-01")), {
      message: `A entrada na turma ${name} é em 01/08/2026, depois do fim da matrícula, em 30/06/2026. Estenda o período da matrícula ou corrija a entrada na turma.`,
    });
    await assert.rejects(saved(input, entering("2026-01-05")), {
      message: `A entrada na turma ${name} é em 05/01/2026, antes do início da matrícula, em 10/01/2026. Estenda o período da matrícula ou corrija a entrada na turma.`,
    });
    await saved(input, entering("2026-06-30"));
    await assertOneChange(input, before);
  }, true);
});

void test("a new payer stays on record when undone, and is offered the next time", async () => {
  await world(async (input) => {
    const { page, tx } = input;
    const person = {
      name: "Pagadora Nova",
      phone: "79900000000",
      email: "pagadora@example.test",
      documentType: "RG" as const,
      documentNumber: "12.345.678-X",
    };
    const create = (extra: NonNullable<Sent["extra"]>): Promise<StudentLedger> =>
      saved(input, { row: enrollment(), extra });
    const people = (): Promise<number> => tx.payer.count({ where: { email: person.email } });
    await create({ newPayer: person });
    const change = page.ledger.changes.at(-1)!;
    assert.equal(change.newPayer, person.name);
    await page.revert(change.id);
    assert.equal(await people(), 1);
    await assert.rejects(create({ newPayer: { ...person, documentNumber: "12345678x" } }), {
      message: /Este documento já é de Pagadora Nova/,
    });
    // Someone recorded before documents were asked for is told by the name and the e-mail.
    const old = await tx.payer.create({
      data: { name: "Pagador Antigo", email: "antigo@example.test" },
    });
    const same = {
      ...person,
      name: " pagador  antigo ",
      email: "Antigo@example.test",
      documentNumber: "98.765.432-1",
    };
    await assert.rejects(create({ newPayer: same }), {
      message: /Pagador Antigo já está no cadastro com este nome e este e-mail/,
    });
    assert.equal(await people(), 1);
    const service = finance(tx, input.school.actorId);
    assert.deepEqual(await service.payersWithDocument(same), [{ id: old.id, name: old.name }]);
    const [known] = await service.payersWithDocument(person);
    await create({ payerId: known!.id });
    assert.equal(await people(), 1);
  }, true);
});

/** The first contract of an enrollment on record: the same one, before and after. */
async function agreeOn(
  input: World,
  {
    enrollmentId,
    period,
    renews,
    ofClass = false,
  }: {
    enrollmentId: string;
    period?: { start?: string; end?: string };
    /** The contract whose conditions go on in this one. */
    renews?: string;
    /** Known only by its class, which stays held by hand once a contract came. */
    ofClass?: boolean;
  },
): Promise<void> {
  const { page, tx, school } = input;
  const before = await snapshot(input);
  const known = page.ledger.enrollments.find(({ id }) => id === enrollmentId)!;
  assert.equal(known.contractId, null);
  const count = await tx.registration.count({ where: { studentId: page.studentId } });
  const row: LedgerEnrollment = {
    ...known,
    ...period,
    contractId: randomUUID(),
    agreed: true,
    monthly: 30_000,
    rules: [{ from: null, terms: TERMS }],
  };
  const tuitions = monthsOf(row, ["2026-02-10", "2026-03-10"]);
  await page.save(
    {
      enrollments: page.ledger.enrollments.map((item) => (item.id === row.id ? row : item)),
      charges: [...page.ledger.charges, ...tuitions],
    },
    {
      payerId: school.payerId,
      sheet: { enrollmentId, agreedOn: TODAY, ...(renews && { renews }) },
    },
  );
  assert.deepEqual(
    page.ledger.enrollments.find(({ id }) => id === enrollmentId),
    row,
  );
  assert.equal(page.ledger.enrollments.length, before.ledger.enrollments.length);
  assert.equal(await tx.registration.count({ where: { studentId: page.studentId } }), count);
  const contract = await tx.contract.findUniqueOrThrow({ where: { id: row.contractId! } });
  assert.equal(contract.registrationId, enrollmentId);
  assert.equal(contract.monthlyAmountCents, 30_000);
  if (!ofClass) return assertOneChange(input, before);
  const [written, changeId] = [page.ledger, page.ledger.changes.at(-1)!.id];
  for (let turn = 0; turn < 2; turn += 1) {
    await page.revert(changeId);
    assert.deepEqual(seen(page.ledger), seen(before.ledger));
    await page.revert(changeId);
    assert.deepEqual(seen(page.ledger), seen(written));
  }
}

void test("an enrollment with only its period gets a contract, also without school settings", async () => {
  await world(async (input) => {
    await input.tx.financeSettings.deleteMany({});
    const row = enrollment(withoutContract);
    await saved(input, { row });
    await agreeOn(input, {
      enrollmentId: row.id,
      period: { start: "2026-02-01", end: "2026-09-10" },
    });
    const again = input.page.ledger.enrollments.find(({ id }) => id === row.id)!;
    await assert.rejects(
      input.page.save(
        { enrollments: input.page.ledger.enrollments, charges: input.page.ledger.charges },
        { payerId: input.school.payerId, sheet: { enrollmentId: again.id, agreedOn: TODAY } },
      ),
      /já tem contrato/u,
    );
  }, true);
});

void test("an enrollment with only its class, and attendance in it, gets a contract", async () => {
  await world(async (input) => {
    const { page, tx, school, stages } = input;
    const stay = {
      id: randomUUID(),
      classId: school.classId,
      name: page.ledger.classes.find(({ id }) => id === school.classId)!.name,
      from: "2026-01-12",
      to: null,
    };
    const row = enrollment({ ...withoutContract, classes: [stay] });
    await saved(input, { row, sheet: { stages: [{ stayId: stay.id, stageId: stages[0] }] } });
    await markAttendance(tx, {
      classId: school.classId,
      enrollmentId: stay.id,
      date: "2026-01-14",
      status: "PRESENT",
    });
    await agreeOn(input, { enrollmentId: row.id });
  }, true);
});

void test("a class that nobody wrote an enrollment for gets a contract", async () => {
  await world(async (input) => {
    const { page, tx, school, stages } = input;
    const stayId = randomUUID();
    await tx.enrollment.create({
      data: {
        id: stayId,
        studentId: page.studentId,
        classId: school.classId,
        entryDate: new Date("2026-01-12"),
        progressRecords: { create: { stageId: stages[0], startDate: new Date("2026-01-12") } },
      },
    });
    await settleRegistrations(tx, [page.studentId]);
    await page.reload();
    const [row] = page.ledger.enrollments;
    await agreeOn(input, { enrollmentId: row!.id, ofClass: true });
  }, true);
});

void test("a book already sold stays with the enrollment when the contract comes and goes", async () => {
  await world(async (input) => {
    const { page, school, stages } = input;
    const row = enrollment(withoutContract);
    const book = bookOf(row, { description: "Second book", due: "2026-02-10" });
    await saved(input, {
      row,
      charges: [book],
      extra: {
        payerId: school.payerId,
        books: [{ seenPriceCents, stageIds: [stages[0]], chargeIds: [book.id] }],
      },
    });
    await agreeOn(input, { enrollmentId: row.id });
    const changeId = page.ledger.changes.at(-1)!.id;
    const loose = feeOf(row, "2026-02-05");
    await page.save({
      enrollments: page.ledger.enrollments,
      charges: [...page.ledger.charges, loose],
    });
    await assert.rejects(page.revert(changeId), /recebeu cobranças ou livros depois/u);
  }, true);
});

/** The first class of an enrollment on record, from the panel that only asks for it. */
async function classFor(
  { page, school, stages }: World,
  { id, from = "2026-01-20" }: { id: string; from?: string },
): Promise<string> {
  const stay = {
    id: randomUUID(),
    classId: school.classId,
    name: page.ledger.classes.find((row) => row.id === school.classId)!.name,
    from,
    to: null,
  };
  const { enrollments, charges } = page.ledger;
  await page.save(
    {
      enrollments: enrollments.map((row) => (row.id === id ? { ...row, classes: [stay] } : row)),
      charges,
    },
    {
      sheet: {
        enrollmentId: id,
        agreedOn: TODAY,
        stages: [{ stayId: stay.id, stageId: stages[0] }],
      },
    },
  );
  return stay.id;
}

void test("an enrollment without a class gets its first one, with or without a contract", async () => {
  for (const terms of [withoutContract, {}])
    await world(async (input) => {
      const { page, school } = input;
      const row = enrollment(terms);
      await saved(input, {
        row,
        charges: row.agreed ? monthsOf(row, ["2026-02-10"]) : [],
        extra: { payerId: school.payerId },
      });
      const before = await snapshot(input);
      const stayId = await classFor(input, { id: row.id });
      const kept = page.ledger.enrollments.find(({ id }) => id === row.id)!;
      assert.deepEqual(
        kept.classes.map(({ id }) => id),
        [stayId],
      );
      assert.equal(kept.contractId, row.contractId);
      assert.equal(page.ledger.enrollments.length, 1);
      await assertOneChange(input, before);
      await page.revert(page.ledger.changes[0]!.id, "SINCE");
      assert.deepEqual(page.ledger.enrollments, []);
    }, true);
});

void test("a first class outside the period is refused, and one with attendance does not leave", async () => {
  await world(async (input) => {
    const row = enrollment(withoutContract);
    await saved(input, { row });
    await assert.rejects(
      classFor(input, { id: row.id, from: "2026-07-01" }),
      /depois do fim da matrícula/u,
    );
  }, true);
  await world(async (input) => {
    const { page, tx, school } = input;
    const row = enrollment(withoutContract);
    await saved(input, { row });
    const enrollmentId = await classFor(input, { id: row.id });
    await markAttendance(tx, {
      classId: school.classId,
      enrollmentId,
      date: "2026-01-22",
      status: "PRESENT",
    });
    await assert.rejects(
      page.revert(page.ledger.changes.at(-1)!.id),
      /Encerre a matrícula em vez de desfazer/u,
    );
  }, true);
});

async function leftClass(
  tx: TransactionClient,
  { id, on }: { id: string; on: string },
): Promise<void> {
  const last = new Date(on);
  await tx.pedagogicalProgress.updateMany({
    where: { enrollmentId: id },
    data: { endDate: last, endReason: "COMPLETED" },
  });
  await tx.enrollment.update({
    where: { id },
    data: { exitDate: last, exitReason: "COMPLETED" },
  });
}
/** Published in a class of the next semester without a contract, as the class formation does. */
async function published({ tx, page, school, nextClassId, stages }: World): Promise<string> {
  const id = randomUUID();
  const entryDate = new Date(NEXT_START);
  await leftClass(tx, { id: school.enrollmentId, on: "2026-06-30" });
  await tx.enrollment.create({
    data: {
      id,
      studentId: school.studentId,
      classId: nextClassId,
      entryDate,
      progressRecords: { create: { stageId: stages[0], startDate: entryDate } },
    },
  });
  await settleRegistrations(tx, [school.studentId]);
  await page.reload();
  return id;
}
const renewsLinks = ({ tx, page }: World): Promise<object[]> =>
  tx.registration.findMany({
    where: { studentId: page.studentId },
    select: { id: true, renewedFromId: true },
    orderBy: { id: "asc" },
  });

void test("a new enrollment begins the day after the last one, which gets its contract by itself", async () => {
  await world(async (input) => {
    const { page, tx, school } = input;
    const waiting = await published(input);
    const before = await snapshot(input);
    const links = await renewsLinks(input);
    const sent = await renewal(input, false);
    const plain = { ...sent.row, risk: false, classes: [] };
    // The same period, some days before its end, and its very last day.
    for (const start of [NEXT_START, "2026-12-20", NEXT_END])
      await assert.rejects(
        saved(input, { ...sent, row: { ...plain, start, end: "2027-06-30" } }),
        /vai até 31\/12\/2026\. A nova pode começar em 01\/01\/2027\. Para pôr contrato na que já existe, use Combinar mensalidades nela/u,
      );
    await page.reload();
    assert.deepEqual(seen(page.ledger), seen(before.ledger));
    const [prior] = page.ledger.enrollments;
    await agreeOn(input, { enrollmentId: waiting, renews: prior!.id, ofClass: true });
    const { contractId } = page.ledger.enrollments.find(({ id }) => id === waiting)!;
    const contract = await tx.contract.findUniqueOrThrow({ where: { id: contractId! } });
    // The old one has its renewal, so nobody is asked to renew it again.
    assert.equal(contract.renewedFromId, school.contractId);
    await page.revert(page.ledger.changes.at(-1)!.id);
    assert.deepEqual(await renewsLinks(input), links);
    await agreeOn(input, { enrollmentId: waiting, renews: prior!.id, ofClass: true });
    const next = enrollment({ start: "2027-01-01", end: "2027-06-30" });
    await saved(input, { row: next });
    assert.equal(page.ledger.enrollments.length, 3);
  });
});

void test("one renewed without its contract gets it later, still going on from the same", async () => {
  await world(async (input) => {
    const { page, tx, school } = input;
    const renews = page.ledger.enrollments[0]!.id;
    const period = { start: NEXT_START, end: NEXT_END };
    const row = enrollment({ ...withoutContract, ...period });
    await saved(input, { row, sheet: { renews } });
    const links = await renewsLinks(input);
    await agreeOn(input, { enrollmentId: row.id, renews });
    const { contractId } = page.ledger.enrollments.find(({ id }) => id === row.id)!;
    const contract = await tx.contract.findUniqueOrThrow({ where: { id: contractId! } });
    assert.equal(contract.renewedFromId, school.contractId);
    await page.revert(page.ledger.changes.at(-1)!.id);
    assert.deepEqual(await renewsLinks(input), links);
  });
});

void test("what counts is the day the last one really ended", async () => {
  await world(async (input) => {
    const { page, tx } = input;
    const waiting = await published(input);
    // Already out on this day, as in the rest of the system.
    await leftClass(tx, { id: waiting, on: "2026-08-10" });
    await settleRegistrations(tx, [page.studentId]);
    await page.reload();
    const row = enrollment({ start: "2026-08-09", end: NEXT_END });
    await assert.rejects(saved(input, { row }), /A nova pode começar em 10\/08\/2026/u);
    await page.reload();
    await saved(input, { row: { ...row, start: "2026-08-10" } });
    assert.ok(page.ledger.enrollments.some(({ id }) => id === row.id));
  });
});

void test("agreeing the tuition does not take the period into another enrollment", async () => {
  await world(async (input) => {
    const { page } = input;
    const waiting = await published(input);
    const later = enrollment({ start: "2027-01-01", end: "2027-06-30" });
    await saved(input, { row: later });
    const agreed = (period: { start?: string; end?: string }): Promise<void> =>
      agreeOn(input, { enrollmentId: waiting, period, ofClass: true });
    await assert.rejects(
      agreed({ end: "2027-01-01" }),
      /começa em 01\/01\/2027\. O fim desta pode ir até 31\/12\/2026\./u,
    );
    await page.reload();
    for (const start of [CURRENT_END, CURRENT_START]) {
      await assert.rejects(
        agreed({ start }),
        /vai até 01\/05\/2026\. O início desta pode ser a partir de 02\/05\/2026\./u,
      );
      await page.reload();
    }
    await agreed({ end: "2026-12-20" });
  });
});
