import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db, type Prisma, type TransactionClient } from "@lazuli/db";
import { settleRegistrations } from "@lazuli/db/registrations";
import {
  closeEnrollment,
  givenBack,
  lastHeld,
  leavingOn,
  owedAround,
  removeEnrollment,
  type Closing,
  type ClosingReason,
} from "@lazuli/domain/student-ledger";
import type {
  LedgerCharge,
  LedgerClosing,
  LedgerEnrollment,
  StudentLedger,
} from "@lazuli/validators";
import { readAcademicImage, type AcademicImage } from "../../src/enrollment/academic-image.js";
import { endEnrollment } from "../../src/enrollment/end.js";
import { finance } from "../../src/finance/index.js";
import { contractMaterialFixture } from "../support/contract-material-fixture.js";
import { ledgerPage, newCharge, type LedgerPage } from "../support/ledger-scenario.js";
import type { Scene } from "../support/restructure-scenario.js";
import {
  markAttendance,
  rolledBack,
  siblingsFixture,
  type SchoolFixture,
} from "../support/termination-fixture.js";

// Tuitions of R$ 300 fall on 10/01, 10/02, 10/03 and 10/04: one is overdue and three are ahead.
const TODAY = "2026-01-30";
void after(() => db.$disconnect());

type World = { tx: TransactionClient; school: SchoolFixture; page: LedgerPage };
async function world(work: (input: World) => Promise<void>, prepare?: Prepare): Promise<void> {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    await prepare?.({ tx, school });
    const service = finance(tx, school.actorId);
    const page = await ledgerPage({ tx, service, contractId: school.contractId } as Scene);
    await work({ tx, school, page });
  });
}
type Prepare = (input: Pick<World, "tx" | "school">) => Promise<void>;

/** Everything outside the charges that an ending can touch, straight from the tables. */
type Books = {
  academic: AcademicImage;
  status: string;
  contracts: Prisma.ContractGetPayload<{ select: typeof contractSelect }>[];
  orders: Prisma.OrderGetPayload<{ select: typeof orderSelect }>[];
  agreements: { id: string }[];
};
const contractSelect = {
  id: true,
  terminatedAt: true,
  terminationCommandId: true,
  terminationSnapshot: true,
  endsOn: true,
} as const;
const orderSelect = {
  id: true,
  kind: true,
  contractId: true,
  payerId: true,
  cancelledAt: true,
  principalAmountCents: true,
  beneficiaries: { where: { deletedAt: null }, select: { studentId: true } },
} as const;
async function booksOf({ tx, page: { studentId } }: World): Promise<Books> {
  const orders = {
    OR: [{ contract: { studentId } }, { beneficiaries: { some: { studentId } } }],
  };
  const orderBy = { id: "asc" } as const;
  const student = await tx.student.findUniqueOrThrow({ where: { id: studentId } });
  const academic = await readAcademicImage(tx, studentId);
  return {
    // The movement that ended a class stays in its history, cancelled.
    academic: {
      ...academic,
      actions: academic.actions.filter((row) => row.status !== "CANCELLED"),
    },
    status: student.status,
    contracts: await tx.contract.findMany({
      where: { studentId },
      select: contractSelect,
      orderBy,
    }),
    orders: await tx.order.findMany({ where: orders, select: orderSelect, orderBy }),
    agreements: await tx.installmentAgreement.findMany({
      where: { installment: { order: orders } },
      select: { id: true },
      orderBy,
    }),
  };
}
type Seen = Pick<StudentLedger, "enrollments" | "charges" | "balances" | "unlinkedClasses">;
const seen = (ledger: StudentLedger): Seen => {
  const { enrollments, charges, balances, unlinkedClasses } = ledger;
  return { enrollments, charges, balances, unlinkedClasses };
};

/** Undoing brings everything back; redoing ends it again the same way. */
async function assertComesBack(
  input: World,
  before: { ledger: StudentLedger; books: Books },
): Promise<void> {
  const { page } = input;
  const closed = page.ledger;
  const closedBooks = await booksOf(input);
  const changeId = closed.changes.at(-1)!.id;
  await page.revert(changeId);
  assert.deepEqual(seen(page.ledger), seen(before.ledger));
  assert.deepEqual(await booksOf(input), before.books);
  await page.revert(changeId);
  assert.deepEqual(seen(page.ledger), seen(closed));
  const redone = await booksOf(input);
  assert.equal(redone.status, closedBooks.status);
  assert.deepEqual(
    redone.academic.enrollments.map(({ exitDate, exitReason }) => [exitDate, exitReason]),
    closedBooks.academic.enrollments.map(({ exitDate, exitReason }) => [exitDate, exitReason]),
  );
  await page.revert(changeId);
  assert.deepEqual(seen(page.ledger), seen(before.ledger));
  assert.deepEqual(await booksOf(input), before.books);
}

async function statusOf({ tx, page }: World): Promise<string> {
  const { status } = await tx.student.findUniqueOrThrow({ where: { id: page.studentId } });
  return status;
}

type Ending = Partial<Omit<Closing, "enrollmentId" | "leaving">> & {
  reason: Exclude<ClosingReason, "MISTAKE">;
  classes?: string[];
  enrollment?: LedgerEnrollment;
  payerId?: string;
};
type Sent = { closing: LedgerClosing; credit: ReturnType<typeof closeEnrollment>["credit"] };
async function end({ page }: World, input: Ending): Promise<Sent> {
  const { ledger } = page;
  const enrollment = input.enrollment ?? ledger.enrollments[0]!;
  const { reason, on = TODAY, classes = enrollment.classes.map(({ id }) => id), payerId } = input;
  const leaving = leavingOn(ledger.details.openStays, { chosen: classes, on });
  const { overdue = "keep", coming = "cancel", fee = null, joined = null } = input;
  const enrollmentId = enrollment.id;
  const next = closeEnrollment(ledger, {
    enrollmentId,
    on,
    overdue,
    coming,
    fee,
    joined,
    leaving,
  });
  const closing = { enrollmentId, reason, on, leaving };
  await page.save(facts(next.ledger), { closing, ...(payerId && { payerId }) });
  return { closing, credit: next.credit };
}
const facts = (ledger: StudentLedger): Pick<StudentLedger, "enrollments" | "charges"> => ({
  enrollments: ledger.enrollments,
  charges: ledger.charges.map((row) => ({ ...row, extended: row.extended ?? null })),
});
const snapshot = async (input: World): Promise<{ ledger: StudentLedger; books: Books }> => ({
  ledger: input.page.ledger,
  books: await booksOf(input),
});
const FEE = { description: "Multa por sair antes" };
const dues = (rows: LedgerCharge[]): string[] => rows.map(({ due }) => due);

void test("each reason ends the contract, the class and the student's situation, and all of it comes back", async () => {
  for (const reason of ["DROPPED", "SUSPENDED", "COMPLETED"] as const)
    for (const on of [TODAY, "2026-01-20"])
      await world(async (input) => {
        const before = await snapshot(input);
        await end(input, { reason, on, fee: { ...FEE, id: randomUUID(), cents: 9000 } });
        const { ledger } = input.page;
        const [enrollment] = ledger.enrollments;
        assert.deepEqual([enrollment!.endedOn, enrollment!.classes[0]!.to], [on, on]);
        assert.deepEqual(dues(ledger.charges.filter(({ canceled }) => canceled)), [
          "2026-02-10",
          "2026-03-10",
          "2026-04-10",
        ]);
        const { status, academic } = await booksOf(input);
        assert.equal(status, reason);
        assert.equal(academic.enrollments[0]!.exitReason, reason);
        assert.equal(academic.progress[0]!.endReason, reason);
        await assertComesBack(input, before);
      });
});

void test("overdue charges can be forgiven one by one or become one charge with its own date", async () => {
  await world(async (input) => {
    const { page } = input;
    const before = await snapshot(input);
    const { overdue, coming } = owedAround(page.ledger, {
      enrollmentId: page.ledger.enrollments[0]!.id,
      on: "2026-03-15",
    });
    assert.deepEqual([overdue.length, coming.length], [3, 1]);
    const [first, ...others] = overdue;
    const joined = {
      id: randomUUID(),
      description: "Acerto da saída",
      cents: others.reduce((sum, { cents }) => sum + cents, 0),
      due: "2026-05-20",
      chargeIds: others.map(({ charge }) => charge.id),
    };
    await end(input, { reason: "DROPPED", overdue: [first!.charge.id], joined });
    const open = page.ledger.charges.filter(({ canceled }) => !canceled);
    assert.deepEqual(
      open.map(({ description, due, cents }) => [description, due, cents]),
      [["Acerto da saída", "2026-05-20", 60_000]],
    );
    assert.equal(page.ledger.balances[joined.id], 60_000);
    await assertComesBack(input, before);
  });
});

void test("the rest of a charge paid in part is forgiven, and the money stays where it came in", async () => {
  await world(async (input) => {
    const { page, school } = input;
    const [id] = school.installmentIds as [string];
    await page.receive({ id, on: TODAY, cents: 10_000, answer: "open" });
    const before = await snapshot(input);
    assert.equal(page.ledger.balances[id], 20_000);
    await end(input, { reason: "DROPPED", overdue: [id] });
    assert.equal(page.ledger.balances[id], 0);
    assert.equal(page.charge(id).settled?.forgiven, 20_000);
    assert.equal(page.charge(id).receipts.length, 1);
    // The history has the charge itself, to tell how much was let go.
    const told = page.ledger.changes.at(-1)!.charges.find((row) => row.id === id);
    assert.deepEqual(
      [told?.before?.settled?.forgiven, told?.after?.settled?.forgiven],
      [0, 20_000],
    );
    await assertComesBack(input, before);
  });
});

void test("credit of a cancelled charge goes to what is still owed, or is left with the enrollment", async () => {
  for (const overdue of ["keep", "cancel"] as const)
    await world(async (input) => {
      const { page, school } = input;
      const [late, next] = school.installmentIds as [string, string];
      // R$ 25 above February, taken off March; January is still owed.
      await page.receive({ id: next, on: TODAY, cents: 32_500, answer: "next" });
      const holder = page.ledger.charges.find(({ credits }) => credits.length > 0)!;
      const before = await snapshot(input);
      const { credit } = await end(input, { reason: "DROPPED", overdue });
      if (holder.id === late) {
        assert.equal(credit.left, overdue === "cancel" ? 2500 : 0);
      } else assert.equal(credit.left + credit.used.reduce((sum, row) => sum + row.cents, 0), 2500);
      const kept = page.ledger.enrollments[0]!.credits.reduce((sum, { cents }) => sum + cents, 0);
      assert.equal(kept, credit.left);
      await assertComesBack(input, before);
    });
});

void test("more time already given comes back with the cancelled charge", async () => {
  await world(async (input) => {
    const { page, school } = input;
    const [id] = school.installmentIds as [string];
    await page.change(id, {
      due: "2026-02-20",
      extended: { on: TODAY, owed: 0, from: "2026-02-20" },
    });
    const before = await snapshot(input);
    assert.equal(before.books.agreements.length, 1);
    await end(input, { reason: "DROPPED" });
    assert.equal(page.charge(id).canceled, true);
    await assertComesBack(input, before);
  });
});

/** The student is set to change class in March. */
const moving: Prepare = async ({ tx, school }) => {
  const {
    id: _id,
    createdAt: _at,
    updatedAt: _on,
    ...known
  } = await tx.class.findUniqueOrThrow({
    where: { id: school.classId },
  });
  const target = await tx.class.create({
    data: { ...known, internalCode: randomUUID(), portalClassName: "Turma de março" },
  });
  const start = new Date("2026-03-02");
  const source = { enrollmentId: school.enrollmentId };
  const { stageId } = await tx.pedagogicalProgress.findFirstOrThrow({ where: source });
  await tx.pedagogicalProgress.updateMany({
    where: source,
    data: { endDate: start, endReason: "TRANSFERRED" },
  });
  await tx.enrollment.update({
    where: { id: school.enrollmentId },
    data: { exitDate: start, exitReason: "TRANSFERRED" },
  });
  await tx.enrollment.create({
    data: {
      studentId: school.studentId,
      classId: target.id,
      entryDate: start,
      progressRecords: { create: { stageId, startDate: start } },
      actions: {
        create: {
          sourceEnrollmentId: school.enrollmentId,
          kind: "ENTRY",
          status: "SCHEDULED",
          effectiveDate: start,
          recordedById: school.actorId,
        },
      },
    },
  });
};

void test("an entry already scheduled in another class falls with the class, and comes back scheduled", async () => {
  await world(async (input) => {
    const { page, school } = input;
    const before = await snapshot(input);
    assert.equal(page.ledger.enrollments[0]!.classes.length, 2);
    const { closing } = await end(input, { reason: "DROPPED", classes: [school.enrollmentId] });
    assert.deepEqual(
      closing.leaving.map(({ on }) => on),
      [TODAY, null],
    );
    assert.equal(page.ledger.enrollments[0]!.classes.length, 1);
    assert.equal(await statusOf(input), "DROPPED");
    await assertComesBack(input, before);
  }, moving);
});

void test("whoever keeps a class keeps the situation, and the class goes on", async () => {
  await world(async (input) => {
    const before = await snapshot(input);
    await end(input, { reason: "DROPPED", classes: [] });
    const { status, academic } = await booksOf(input);
    assert.equal(status, "ACTIVE");
    assert.equal(academic.enrollments[0]!.exitDate, null);
    await assertComesBack(input, before);
  });
});

void test("an attended class is only left after its last lesson", async () => {
  await world(
    async (input) => {
      const before = await snapshot(input);
      const { closing } = await end(input, { reason: "DROPPED", on: "2026-01-12" });
      assert.deepEqual(
        closing.leaving.map(({ on }) => on),
        ["2026-01-21"],
      );
      assert.equal(input.page.ledger.enrollments[0]!.endedOn, "2026-01-12");
      await assertComesBack(input, before);
    },
    async ({ tx, school: { classId, enrollmentId } }) => {
      await markAttendance(tx, { classId, enrollmentId, date: "2026-01-20", status: "PRESENT" });
    },
  );
});

/** That change of class was published for the next period, and not typed by hand. */
const published: Prepare = async (input) => {
  await moving(input);
  const { tx, school } = input;
  const { enrollmentId: id, studentId, actorId } = school;
  const source = await tx.pedagogicalProgress.findFirstOrThrow({
    where: { enrollmentId: id },
    include: { stage: { select: { trackId: true } } },
  });
  const entry = await tx.enrollmentAction.findFirstOrThrow({ where: { sourceEnrollmentId: id } });
  await tx.semesterPlacement.create({
    data: {
      semesterId: school.periodId,
      studentId,
      trackId: source.stage.trackId,
      stageId: source.stageId,
      sourceEnrollmentId: id,
      sourceProgressId: source.id,
      mode: "ADVANCE",
      continuity: "STAY",
      recordedById: actorId,
      publishedAt: new Date("2026-01-15T12:00:00Z"),
      publishedById: actorId,
      enrollmentId: entry.enrollmentId,
      entryActionId: entry.id,
    },
  });
};

void test("a place already published for the next period is published again by undoing", async () => {
  await world(async (input) => {
    const before = await snapshot(input);
    await end(input, { reason: "DROPPED" });
    const { academic } = await booksOf(input);
    const [placement] = academic.placements;
    assert.deepEqual([placement!.publishedAt, placement!.continuity], [null, "UNDECIDED"]);
    await assertComesBack(input, before);
  }, published);
});

void test("a class renamed since does not keep the ending from being undone", async () => {
  await world(async (input) => {
    const { tx, page, school } = input;
    await end(input, { reason: "DROPPED" });
    await tx.class.update({
      where: { id: school.classId },
      data: { portalClassName: "Turma com outro horário" },
    });
    await page.reload();
    await page.revert(page.ledger.changes.at(-1)!.id);
    const [enrollment] = page.ledger.enrollments;
    assert.deepEqual(
      [enrollment!.endedOn, enrollment!.classes[0]!.name],
      [null, "Turma com outro horário"],
    );
  });
});

void test("a class archived since, or a VIP one with someone else, says why it cannot come back", async () => {
  await world(async (input) => {
    const { tx, page, school } = input;
    await end(input, { reason: "DROPPED" });
    const changeId = page.ledger.changes.at(-1)!.id;
    const where = { id: school.classId };
    await tx.class.update({ where, data: { status: "ARCHIVED" } });
    await assert.rejects(page.revert(changeId), /foi arquivada depois/);
  });
  // Each refusal in its own transaction, as the page has: what the refused undo wrote goes with it.
  await world(async (input) => {
    const { tx, page, school } = input;
    await end(input, { reason: "DROPPED" });
    // The sibling is in the same class.
    const { stageId } = await tx.pedagogicalProgress.findFirstOrThrow({
      where: { enrollmentId: school.enrollmentId },
    });
    await tx.class.update({
      where: { id: school.classId },
      data: { scheduleType: "VIP", capacity: 1, sharedStageId: stageId },
    });
    await assert.rejects(page.revert(page.ledger.changes.at(-1)!.id), /já está com outro aluno/);
  });
});

/** A student who is only in a class: nobody agreed anything yet. */
async function withoutContract(work: (input: World) => Promise<void>): Promise<void> {
  await world(async ({ tx, school }) => {
    const student = await tx.student.create({
      data: { fullName: "Fixture sem contrato", status: "ACTIVE" },
    });
    const progress = await tx.pedagogicalProgress.findFirstOrThrow({
      where: { enrollmentId: school.enrollmentId },
    });
    await tx.enrollment.create({
      data: {
        studentId: student.id,
        classId: school.classId,
        entryDate: new Date("2026-01-05"),
        progressRecords: {
          create: { stageId: progress.stageId, startDate: new Date("2026-01-05") },
        },
      },
    });
    const service = finance(tx, school.actorId);
    const scene = { tx, service, contractId: school.contractId } as Scene;
    await work({ tx, school, page: await ledgerPage(scene, student.id) });
  });
}

void test("an enrollment without a contract ends and comes back too, with or without a fee", async () => {
  for (const cents of [0, 5000])
    await withoutContract(async (input) => {
      const before = await snapshot(input);
      const fee = cents > 0 ? { ...FEE, id: randomUUID(), cents } : null;
      await end(input, {
        reason: "SUSPENDED",
        on: "2026-01-20",
        fee,
        payerId: input.school.payerId,
      });
      const { enrollments, charges } = input.page.ledger;
      assert.deepEqual(
        [enrollments[0]!.endedOn, enrollments[0]!.end],
        ["2026-01-20", "2026-01-20"],
      );
      assert.equal(charges.length, cents > 0 ? 1 : 0);
      assert.equal(await statusOf(input), "SUSPENDED");
      await assertComesBack(input, before);
    });
});

async function removeWrong(
  input: World,
  {
    enrollment,
    classes = enrollment.classes.map(({ id }) => id),
  }: { enrollment: LedgerEnrollment; classes?: string[] },
): Promise<void> {
  const { page } = input;
  const leaving = classes.map((id) => ({ stayId: id, on: null }));
  const next = removeEnrollment(page.ledger, { enrollmentId: enrollment.id, leaving });
  const closing = { enrollmentId: enrollment.id, reason: "MISTAKE" as const, on: TODAY, leaving };
  await page.save(facts(next), { closing });
}

void test("a wrong record leaves with its class and what nobody paid, and the money stays with the student", async () => {
  await world(async (input) => {
    const { page, school } = input;
    const [id] = school.installmentIds as [string];
    await page.receive({ id, on: TODAY, cents: 30_000 });
    const before = await snapshot(input);
    await removeWrong(input, { enrollment: page.ledger.enrollments[0]! });
    assert.deepEqual(page.ledger.enrollments, []);
    assert.deepEqual(
      page.ledger.charges.map((row) => [row.id, row.enrollmentId, row.receipts.length]),
      [[id, null, 1]],
    );
    const { contracts, status } = await booksOf(input);
    assert.deepEqual([contracts.length, status], [0, "ACTIVE"]);
    await assertComesBack(input, before);
  });
  await withoutContract(async (input) => {
    const before = await snapshot(input);
    await removeWrong(input, { enrollment: input.page.ledger.enrollments[0]! });
    assert.deepEqual(input.page.ledger.enrollments, []);
    await assertComesBack(input, before);
  });
});

void test("a wrong record cannot take away a class with presence", async () => {
  await world(
    async (input) => {
      await assert.rejects(
        removeWrong(input, { enrollment: input.page.ledger.enrollments[0]! }),
        /já teve presença/,
      );
    },
    async ({ tx, school: { classId, enrollmentId } }) => {
      await markAttendance(tx, { classId, enrollmentId, date: "2026-01-20", status: "PRESENT" });
    },
  );
});

/** Present in one class and, in the second case, also in another one of the same period. */
const attended =
  (classes: number): Prepare =>
  async ({ tx, school }) => {
    const { classId, enrollmentId, studentId } = school;
    await markAttendance(tx, { classId, enrollmentId, date: "2026-01-20", status: "PRESENT" });
    if (classes === 1) return;
    const {
      id: _id,
      createdAt: _made,
      updatedAt: _saved,
      ...room
    } = await tx.class.findUniqueOrThrow({ where: { id: classId } });
    // Two classes at once are of different tracks.
    const book = await contractMaterialFixture(tx, "Outra trilha ");
    const stageId = book.stageIds[0]!;
    const tag = randomUUID().slice(0, 8);
    const another = await tx.class.create({
      data: { ...room, internalCode: `Outra ${tag}`, portalClassName: `Outra ${tag}` },
    });
    const startDate = new Date("2026-01-06");
    const stay = await tx.enrollment.create({
      data: {
        studentId,
        classId: another.id,
        entryDate: startDate,
        progressRecords: { create: { stageId, startDate } },
      },
    });
    await markAttendance(tx, {
      classId: another.id,
      enrollmentId: stay.id,
      date: "2026-01-21",
      status: "PRESENT",
    });
  };

void test("a wrong record that keeps its attended classes comes back whole, and can be redone", async () => {
  for (const classes of [1, 2])
    for (const linked of [false, true])
      await world(async (input) => {
        const { page, school } = input;
        if (linked) {
          await settleRegistrations(input.tx, [page.studentId]);
          await page.reload();
        }
        await page.receive({ id: school.installmentIds[0]!, on: TODAY, cents: 30_000 });
        const before = await snapshot(input);
        const [wrong] = page.ledger.enrollments;
        assert.equal(wrong!.classes.length, classes);
        await removeWrong(input, { enrollment: wrong!, classes: [] });
        // Each class is left with an enrollment of its own, without a contract.
        assert.deepEqual(
          page.ledger.enrollments.map((row) => [row.contractId, row.classes.map(({ id }) => id)]),
          page.ledger.enrollments.map(({ id }) => [null, [id]]),
        );
        assert.equal(page.ledger.enrollments.length, classes);
        await assertComesBack(input, before);
      }, attended(classes));
});

/** A refusal takes back what it had begun, as the request of the page does. */
async function assertRefused(
  { tx, page }: World,
  { changeId, why }: { changeId: string; why: RegExp },
): Promise<void> {
  await tx.$executeRaw`SAVEPOINT refused`;
  await assert.rejects(page.revert(changeId), why);
  await tx.$executeRaw`ROLLBACK TO SAVEPOINT refused`;
  await page.reload();
}

void test("a wrong record whose class got something of its own says what to do first", async () => {
  await world(async (input) => {
    const { tx, page, school } = input;
    const { payerId } = await tx.contract.findUniqueOrThrow({ where: { id: school.contractId } });
    const before = await snapshot(input);
    await removeWrong(input, { enrollment: page.ledger.enrollments[0]!, classes: [] });
    const changeId = page.ledger.changes.at(-1)!.id;
    const [own] = page.ledger.enrollments;
    // Being there again belongs to the class, and goes back with it.
    const { classId, enrollmentId } = school;
    await markAttendance(tx, { classId, enrollmentId, date: "2026-01-22", status: "PRESENT" });
    await page.reload();
    await page.revert(changeId);
    assert.deepEqual(seen(page.ledger).enrollments, seen(before.ledger).enrollments);
    assert.equal(await tx.attendance.count({ where: { enrollmentId } }), 2);
    await page.revert(changeId);

    const charge = newCharge({ enrollmentId: own!.id });
    const { enrollments, charges } = facts(page.ledger);
    await page.save({ enrollments, charges: [...charges, charge] }, { payerId });
    const charged = page.ledger.changes.at(-1)!.id;
    await assertRefused(input, { changeId, why: /já tem cobrança.*Exclua ou mude de matrícula/ });
    await page.revert(charged);

    const contract = { studentId: page.studentId, payerId, registrationId: own!.id };
    const { id } = await tx.contract.create({ data: { ...contract, startsOn: new Date(TODAY) } });
    await page.reload();
    await assertRefused(input, { changeId, why: /ganhou contrato ou outros dados.*Tire/ });
    await tx.contract.delete({ where: { id } });
    await page.reload();
    await page.revert(changeId);
    assert.deepEqual(seen(page.ledger), seen(before.ledger));
    // And both can be done again, in the order they were.
    await page.revert(changeId);
    await page.revert(charged);
    assert.equal(page.charge(charge.id).enrollmentId, own!.id);
  }, attended(1));
});

void test("what was ended after a wrong record is undone in order, one by one or all at once", async () => {
  for (const reason of ["DROPPED", "SUSPENDED", "COMPLETED"] as const)
    for (const reach of ["ONLY", "SINCE"] as const)
      await world(async (input) => {
        const { page } = input;
        const before = await snapshot(input);
        await removeWrong(input, { enrollment: page.ledger.enrollments[0]!, classes: [] });
        const removed = await snapshot(input);
        const removal = page.ledger.changes.at(-1)!.id;
        await end(input, { reason });
        const ending = page.ledger.changes.at(-1)!.id;
        if (reach === "ONLY") {
          await assert.rejects(page.revert(removal), /Desfaça essa primeiro/u);
          await page.revert(ending);
          assert.deepEqual(seen(page.ledger), seen(removed.ledger));
          assert.deepEqual(await booksOf(input), removed.books);
        }
        await page.revert(removal, reach);
        assert.deepEqual(seen(page.ledger), seen(before.ledger));
        assert.deepEqual(await booksOf(input), before.books);
        // Both can be done again, in the order they were.
        await page.revert(removal);
        assert.deepEqual(seen(page.ledger), seen(removed.ledger));
        await page.revert(ending);
        assert.equal(page.ledger.enrollments[0]!.endedOn, TODAY);
      }, attended(1));
});

/** A book of the contract, sold in two installments. */
const withBook: Prepare = async ({ tx, school }) => {
  const order = await tx.order.findFirstOrThrow({
    where: { contractId: school.contractId, kind: "MATERIAL" },
    include: { material: true },
  });
  const {
    orderId: _orderId,
    commandId: _commandId,
    commandFingerprint: _print,
    ...sale
  } = order.material!;
  await tx.order.create({
    data: {
      kind: "MATERIAL",
      contractId: school.contractId,
      principalAmountCents: 20_000,
      startDate: new Date("2026-02-05"),
      firstDueDate: new Date("2026-02-05"),
      dueDay: 5,
      installmentCount: 2,
      material: {
        create: {
          ...sale,
          payment: "INSTALLMENTS",
          scholarshipPct: 0,
          scholarshipAgreement: null,
          chargedAmountCents: 20_000,
          quotedInstallments: 2,
          quotedInstallmentCents: 10_000,
          cardFeePct: 0,
          cardFeeCents: 0,
        },
      },
      installments: {
        create: [
          { sequenceNumber: 1, amountCents: 10_000, dueDate: new Date("2026-02-05") },
          { sequenceNumber: 2, amountCents: 10_000, dueDate: new Date("2026-03-05") },
        ],
      },
    },
  });
  // Both stood side by side before the day of these tests, whatever the clock of the database says.
  await tx.order.updateMany({
    where: { contractId: school.contractId, kind: "MATERIAL" },
    data: { createdAt: new Date("2026-01-05T12:00:00Z") },
  });
};
const bookOrders = async (input: World): Promise<boolean[]> => {
  const { orders } = await booksOf(input);
  return orders
    .filter(({ kind, principalAmountCents }) => kind === "MATERIAL" && principalAmountCents > 0)
    .map(({ cancelledAt }) => cancelledAt !== null);
};

/** All or part of the last receipt of a charge, handed back today. */
async function giveBack(
  { page }: World,
  { id, cents }: { id: string; cents: number },
): Promise<void> {
  const receipt = lastHeld(page.charge(id))!;
  const next = givenBack(page.ledger, { chargeId: id, on: TODAY, cents });
  assert.notEqual(next, page.ledger);
  await page.save(facts(next), {
    refunds: [{ receiptId: receipt.id, on: TODAY, method: "PIX", cents }],
  });
}

void test("a charge whose money was all given back can be cancelled, and comes back with it", async () => {
  for (const paid of [[30_000], [10_000, 20_000]])
    await world(async (input) => {
      const { page, school } = input;
      const id = school.installmentIds[1]!;
      for (const cents of paid)
        await page.receive({ id, on: TODAY, cents, ...(cents < 30_000 && { answer: "open" }) });
      const full = page.charge(id);
      // From the last receipt to the first, each on its own.
      for (const cents of paid.toReversed()) await giveBack(input, { id, cents });
      assert.deepEqual(
        page.charge(id).receipts.map((row) => [row.id, row.cents]),
        full.receipts.map((row) => [row.id, 0]),
      );
      const before = await snapshot(input);
      await end(input, { reason: "DROPPED", overdue: "cancel" });
      assert.equal(page.charge(id).canceled, true);
      await assertComesBack(input, before);
      const first = page.ledger.changes.at(-1 - paid.length)!.id;
      await page.revert(first, "SINCE");
      assert.deepEqual(page.charge(id).receipts, full.receipts);
      // The same with the ending still in force: back to before the refunds, or the last receipt.
      const received = page.ledger.changes[paid.length - 1]!.id;
      for (const back of ["REFUNDS", "RECEIPT"]) {
        for (const cents of paid.toReversed()) await giveBack(input, { id, cents });
        const given = page.ledger.changes.at(-paid.length)!.id;
        await end(input, { reason: "DROPPED", overdue: "cancel" });
        await page.revert(back === "REFUNDS" ? given : received, "SINCE");
        const { canceled, receipts } = page.charge(id);
        assert.equal(canceled, false);
        assert.deepEqual(receipts, full.receipts.slice(0, back === "REFUNDS" ? undefined : -1));
      }
    });
});

type GivenBack = { paid: number[]; state: "OPEN" | "CANCELED" | "PART" };
const AMOUNTS = [[30_000], [10_000, 20_000], [5000, 10_000, 15_000]];

/** Every way an enrollment ends over money given back: it all returns, in any order. */
async function assertEndsOver(
  input: World,
  { paid, state, reason }: GivenBack & { reason: ClosingReason },
): Promise<void> {
  const { page, school } = input;
  const id = school.installmentIds[1]!;
  for (const cents of paid)
    await page.receive({ id, on: TODAY, cents, ...(cents < 30_000 && { answer: "open" }) });
  if (state === "PART") await giveBack(input, { id, cents: 4000 });
  else for (const cents of paid.toReversed()) await giveBack(input, { id, cents });
  if (state === "CANCELED") await page.change(id, { canceled: true });
  const before = await snapshot(input);
  const steps = before.ledger.changes.map((row) => row.id);
  await (reason === "MISTAKE"
    ? removeWrong(input, { enrollment: page.ledger.enrollments[0]! })
    : end(input, { reason, overdue: "cancel" }));
  await assertComesBack(input, before);
  // With the ending in force again, back to each earlier moment at once, and forward one by one.
  const ending = page.ledger.changes.at(-1)!.id;
  await page.revert(ending);
  const ended = seen(page.ledger);
  for (const from of [paid.length, 0]) {
    await page.revert(steps[from]!, "SINCE");
    assert.equal(page.charge(id).canceled, false);
    assert.equal(page.charge(id).receipts.length, from);
    for (const step of [...steps.slice(from), ending]) await page.revert(step);
    assert.deepEqual(seen(page.ledger), ended);
  }
}

for (const reason of ["MISTAKE", "DROPPED", "SUSPENDED", "COMPLETED"] as const)
  for (const state of ["OPEN", "CANCELED", "PART"] as const)
    for (const paid of AMOUNTS)
      void test(`${reason} over ${paid.length} receipts given back (${state}) comes back whole`, async () => {
        await world((input) => assertEndsOver(input, { paid, state, reason }));
      });

void test("a wrong record brings back the discount of money given back, also when it was saved before", async () => {
  for (const savedBefore of [false, true])
    await world(
      async (input) => {
        const { page, tx, school } = input;
        const id = school.installmentIds[1]!;
        // Twice received and given back, and only then cancelled: the first kept the discount.
        for (let turn = 0; turn < 2; turn += 1) {
          await page.receive({ id, on: TODAY, cents: 27_000 });
          await giveBack(input, { id, cents: 27_000 });
        }
        await page.change(id, { canceled: true });
        assert.equal(page.charge(id).settled?.punctual, 3000);
        const before = await snapshot(input);
        await removeWrong(input, { enrollment: page.ledger.enrollments[0]! });
        if (savedBefore) {
          const where = { id, deletedAt: {} };
          const { deletedAt } = await tx.installment.findFirstOrThrow({ where });
          await tx.installmentAdjustment.updateMany({
            where: { installmentId: id, paymentAllocationId: { not: null } },
            data: { deletedAt },
          });
        }
        await assertComesBack(input, before);
      },
      async ({ tx, school }) => {
        await tx.contract.update({
          where: { id: school.contractId },
          data: { punctualityDiscountPct: 10, standardPunctualityDiscountPct: 10 },
        });
      },
    );
});

void test("a charge given back only in part is still paid, and is not cancelled", async () => {
  await world(async (input) => {
    const { page, school } = input;
    const id = school.installmentIds[1]!;
    await page.receive({ id, on: TODAY, cents: 30_000 });
    await giveBack(input, { id, cents: 10_000 });
    const before = await snapshot(input);
    await assert.rejects(
      page.change(id, { canceled: true }),
      /tem recebimento. Desfaça o recebimento antes de cancelar/u,
    );
    await page.reload();
    await end(input, { reason: "DROPPED", overdue: "cancel" });
    assert.equal(page.charge(id).canceled, false);
    await assertComesBack(input, before);
  });
});

void test("a book is only out of order when none of it is charged, and comes back", async () => {
  await world(async (input) => {
    const { page } = input;
    const before = await snapshot(input);
    const books = page.ledger.charges.filter(({ kind }) => kind === "MATERIAL");
    assert.equal(books.length, 2);
    await end(input, { reason: "DROPPED", coming: [books[0]!.id] });
    assert.deepEqual(await bookOrders(input), [false]);
    await assertComesBack(input, before);
    await end(input, { reason: "DROPPED", coming: books.map(({ id }) => id) });
    assert.deepEqual(await bookOrders(input), [true]);
    await assertComesBack(input, before);
    await removeWrong(input, { enrollment: page.ledger.enrollments[0]! });
    assert.deepEqual(page.ledger.charges, []);
    await assertComesBack(input, before);
  }, withBook);
});

void test("undoing back to before several changes brings the enrollment back with them", async () => {
  await world(async (input) => {
    const { page, school } = input;
    const before = await snapshot(input);
    await page.save({
      enrollments: page.ledger.enrollments,
      charges: [
        ...page.ledger.charges,
        newCharge({ enrollmentId: page.ledger.enrollments[0]!.id }),
      ],
    });
    const [first] = page.ledger.changes;
    await end(input, { reason: "DROPPED" });
    await page.receive({ id: school.installmentIds[0]!, on: TODAY, cents: 30_000 });
    await page.revert(first!.id, "SINCE");
    assert.deepEqual(seen(page.ledger), seen(before.ledger));
    const { academic, status, contracts } = await booksOf(input);
    assert.deepEqual([academic, status], [before.books.academic, "ACTIVE"]);
    assert.deepEqual(contracts, before.books.contracts);
  });
});

void test("what changed after the ending is never undone together with it", async () => {
  await world(async (input) => {
    const { tx, page, school } = input;
    await end(input, { reason: "DROPPED" });
    const changeId = page.ledger.changes.at(-1)!.id;
    const service = finance(tx, school.actorId);
    const review = await service.reviewTerminationUndo(
      school.contractId,
      new Date(`${TODAY}T12:00:00Z`),
    );
    assert.match(review.blockers.join(" "), /página do financeiro do aluno/);
    // Someone chose another situation since: the rest comes back and that choice stays.
    await tx.student.update({ where: { id: page.studentId }, data: { status: "INACTIVE" } });
    await page.reload();
    await page.revert(changeId);
    assert.equal(await statusOf(input), "INACTIVE");
    await page.revert(changeId);
    await tx.enrollment.update({
      where: { id: school.enrollmentId },
      data: { exitDate: new Date("2026-01-28") },
    });
    await tx.pedagogicalProgress.updateMany({
      where: { enrollmentId: school.enrollmentId },
      data: { endDate: new Date("2026-01-28") },
    });
    await page.reload();
    await assert.rejects(page.revert(changeId), /mudou (a mesma cobrança )?depois/);
  });
});

void test("a day ahead, an ended enrollment and an ending without its reason are refused", async () => {
  await world(async (input) => {
    const { page } = input;
    await assert.rejects(
      end(input, { reason: "DROPPED", on: "2026-02-10" }),
      /não pode ser futuro/,
    );
    await assert.rejects(end(input, { reason: "DROPPED", on: "2025-12-20" }), /a partir de 01\/01/);
    const [enrollment] = page.ledger.enrollments;
    await assert.rejects(
      page.save({
        enrollments: [{ ...enrollment!, endedOn: TODAY }],
        charges: page.ledger.charges,
      }),
      /Nada foi salvo/,
    );
    await end(input, { reason: "DROPPED" });
    await assert.rejects(end(input, { reason: "SUSPENDED" }), /já foi encerrada/);
  });
});

type RegistrationSeen = {
  starts: Date | null;
  ends: Date | null;
  ended: Date | null;
  contract: boolean;
  classes: number;
};
async function registrationsOf({ tx, page }: World): Promise<RegistrationSeen[]> {
  const rows = await tx.registration.findMany({
    where: { studentId: page.studentId },
    orderBy: { startsOn: "asc" },
    select: {
      startsOn: true,
      endsOn: true,
      endedOn: true,
      contract: { select: { id: true } },
      enrollments: { select: { enrollmentId: true } },
    },
  });
  return rows.map(({ startsOn, endsOn, endedOn, contract, enrollments }) => ({
    starts: startsOn,
    ends: endsOn,
    ended: endedOn,
    contract: contract !== null,
    classes: enrollments.length,
  }));
}

async function endAndUndo(input: World, reason: Ending["reason"]): Promise<void> {
  await end(input, { reason, payerId: input.school.payerId });
  await input.page.revert(input.page.ledger.changes.at(-1)!.id);
}

/** What the office may do next, the same whether or not something was ended and undone before. */
const NEXT: ((input: World) => Promise<void>)[] = [
  async ({ tx, school, page }) => {
    const stay = await tx.enrollment.findFirstOrThrow({ where: { studentId: page.studentId } });
    await endEnrollment({
      database: tx,
      enrollmentId: stay.id,
      reason: "DROPPED",
      effectiveDate: new Date("2026-01-25"),
      staffUserId: school.actorId,
      now: new Date("2026-01-30T15:00:00Z"),
    });
  },
  async ({ tx, school, page }) => {
    await finance(tx, school.actorId).createMonthlyContract({
      commandId: randomUUID(),
      studentId: page.studentId,
      payerId: school.payerId,
      agreedOn: "2026-01-05",
      startsOn: "2026-01-05",
      endsOn: "2026-06-30",
      durationMonths: 6,
      firstDueDate: "2026-01-10",
      monthlyAmountCents: 30_000,
    });
  },
];

void test("after undoing, a student with only a class goes on as if nothing had ended", async () => {
  for (const next of NEXT) {
    let expected: RegistrationSeen[] = [];
    await withoutContract(async (input) => {
      await next(input);
      expected = await registrationsOf(input);
    });
    assert.equal(expected.length, 1);
    for (const settled of [false, true])
      for (const reason of ["DROPPED", "SUSPENDED", "COMPLETED"] as const)
        await withoutContract(async (input) => {
          if (settled) {
            await settleRegistrations(input.tx, [input.page.studentId]);
            await input.page.reload();
          }
          await endAndUndo(input, reason);
          await next(input);
          assert.deepEqual(await registrationsOf(input), expected);
        });
  }
});

void test("a class kept without a contract goes on after the last day of the enrollment", async () => {
  await withoutContract(async (input) => {
    const before = await snapshot(input);
    await end(input, { reason: "DROPPED", classes: [] });
    assert.equal(input.page.ledger.enrollments[0]!.endedOn, TODAY);
    await assertComesBack(input, before);
  });
});

void test("cancelling all of them forgives the rest of what was paid in part", async () => {
  for (const [side, on] of [
    ["overdue", TODAY],
    ["coming", "2026-01-08"],
  ] as const)
    await world(async (input) => {
      const { page, school } = input;
      const [id] = school.installmentIds as [string];
      await page.receive({ id, on: "2026-01-06", cents: 10_000, answer: "open" });
      const before = await snapshot(input);
      await end(input, { reason: "DROPPED", on, [side]: "cancel" });
      assert.equal(page.ledger.balances[id], 0);
      assert.equal(page.charge(id).receipts[0]!.cents, 10_000);
      const { outstandingCents } = await finance(input.tx, school.actorId).studentSummary({
        studentId: page.studentId,
        now: new Date("2026-01-30T15:00:00Z"),
      });
      assert.equal(outstandingCents, 0);
      await assertComesBack(input, before);
    });
});

void test("finishing is not leaving, also for the older screens", async () => {
  for (const [reason, kind, status] of [
    ["COMPLETED", "COMPLETION", "COMPLETED"],
    ["SUSPENDED", "PAUSE", "PAUSED"],
    ["DROPPED", "WITHDRAWAL", "TERMINATED"],
  ] as const)
    await world(async (input) => {
      const { page, school } = input;
      await end(input, { reason });
      const service = finance(input.tx, school.actorId);
      const now = new Date("2026-01-30T15:00:00Z");
      const { latestTermination } = await service.studentSummary({
        studentId: page.studentId,
        now,
      });
      const review = await service.reviewTerminationUndo(school.contractId, now);
      assert.deepEqual([latestTermination?.kind, review.kind], [kind, kind]);
      assert.deepEqual(page.ledger.details.endedElsewhere, []);
      const periods = await service.studentPeriods({ studentId: page.studentId, now });
      assert.deepEqual(
        periods.flatMap(({ contracts }) => contracts.map((row) => row.status)),
        [status],
      );
    });
});

void test("an ending from the older screen shows where it was made, and is undone there", async () => {
  await world(async ({ tx, school, page }) => {
    const service = finance(tx, school.actorId);
    const now = new Date("2026-01-30T15:00:00Z");
    const { version } = await service.previewTermination(school.contractId, now);
    await service.confirmTermination(
      {
        contractId: school.contractId,
        commandId: randomUUID(),
        version,
        feeCents: 0,
        retainedChargesCents: 0,
        dueDate: "2026-02-20",
        enrollmentIds: [school.enrollmentId],
        reason: "Saiu",
        acknowledged: true,
      },
      now,
    );
    await page.reload();
    const { enrollments, changes, details } = page.ledger;
    assert.deepEqual(changes, []);
    assert.deepEqual(details.endedElsewhere, [
      {
        contractId: school.contractId,
        enrollmentId: enrollments[0]!.id,
        on: TODAY,
        at: now.toISOString(),
        kind: "WITHDRAWAL",
      },
    ]);
    const { contractId } = school;
    const { terminationId } = await service.reviewTerminationUndo(contractId, now);
    await service.undoTermination({ contractId, terminationId }, now);
    await page.reload();
    assert.deepEqual(page.ledger.details.endedElsewhere, []);
  });
});

void test("the history says which situation the student goes back to, unless someone changed it", async () => {
  await world(async (input) => {
    const { tx, page } = input;
    const status = async (value: "INACTIVE" | "SUSPENDED"): Promise<void> => {
      await tx.student.update({ where: { id: page.studentId }, data: { status: value } });
      await page.reload();
    };
    await status("INACTIVE");
    await end(input, { reason: "DROPPED" });
    const { id } = page.ledger.changes.at(-1)!;
    assert.deepEqual(page.ledger.details.returnsTo[id], { only: "INACTIVE", since: "INACTIVE" });
    await status("SUSPENDED");
    assert.deepEqual(page.ledger.details.returnsTo[id], { only: null, since: null });
    await page.revert(id);
    assert.equal(page.ledger.details.status, "SUSPENDED");
    assert.deepEqual(page.ledger.details.returnsTo[id], { only: null, since: null });
  });
});
