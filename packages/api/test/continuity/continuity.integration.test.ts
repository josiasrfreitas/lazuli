import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, beforeEach, describe, it } from "node:test";
import { createCaller, type StaffUser } from "@lazuli/api";
import { db, Prisma } from "@lazuli/db";
import { SESSIONS_GENERATE_WORKFLOW } from "@lazuli/job-contracts";
import type { ContinuitySaveInput, CreateMonthlyContractInput } from "@lazuli/validators";
import {
  cleanEnrollmentFixtures,
  createPersonalizedClassFor,
  createRegularClassFor,
  createStudentFor,
  ENROLLMENT_ADMIN_ID,
  ensureTeacherFor,
  seedTwoStageCatalogFor,
} from "../support/enrollment/fixtures.js";

const config = {
  prefix: "Continuity ",
  catalogKey: "continuity",
  catalogKeyPrefix: "continuity",
  teacherId: "00000000-0000-0000-0000-00000000c017",
  teacherEmail: "continuity@example.com",
  teacherName: "Continuity Teacher",
  semesterName: "Continuity 2093.1",
  semesterStart: "2093-02-01",
  semesterEnd: "2093-06-30",
};
const TODAY = "2093-05-10";
const NEXT_START = "2093-08-01";
const CONTRACT_END = "2093-06-30";
const BOOK_CENTS = 54_000;
const BOOK_INSTALLMENTS = 6;
const BOOK_VERSION = createHash("sha256")
  .update(`["single-receipt-v1",${BOOK_INSTALLMENTS},10000,10]`)
  .digest("hex");
const admin: StaffUser = {
  id: ENROLLMENT_ADMIN_ID,
  role: "ADMIN",
  name: "Coordenação",
  email: "admin@example.com",
  isEnabled: true,
};
type Service = ReturnType<typeof createCaller>;
const as = (staffUser: StaffUser, day = TODAY): Service =>
  createCaller({
    db,
    staffUser,
    now: new Date(`${day}T15:00:00Z`),
    sessionGenerationQueue: {
      enqueueSessionsGenerate: (payload) =>
        Promise.resolve({
          workflowName: SESSIONS_GENERATE_WORKFLOW,
          jobId: "continuity-job",
          payload,
        }),
    },
  });

async function clean(): Promise<void> {
  const student = { fullName: { startsWith: config.prefix } };
  const semester = { name: { startsWith: config.prefix } };
  const contract = { student };
  await db.semesterPlacementRevision.deleteMany({ where: { placement: { student } } });
  await db.semesterPlacement.deleteMany({ where: { student } });
  await db.semesterClassPlan.deleteMany({ where: { semester } });
  await db.activityEvent.deleteMany({ where: { actorId: admin.id } });
  await db.materialOrderItem.deleteMany({ where: { materialOrder: { order: { contract } } } });
  await db.materialOrder.deleteMany({ where: { order: { contract } } });
  await db.installment.deleteMany({ where: { order: { contract } } });
  await db.order.deleteMany({ where: { contract } });
  await db.contractBook.deleteMany({ where: { contract } });
  await db.contract.updateMany({ where: contract, data: { renewedFromId: null } });
  await db.enrollmentAction.deleteMany({ where: { enrollment: { student } } });
  await db.attendance.deleteMany({ where: { enrollment: { student } } });
  await db.$transaction([
    db.pedagogicalProgress.deleteMany({ where: { enrollment: { student } } }),
    db.enrollment.deleteMany({ where: { student } }),
  ]);
  await db.classScheduleSlot.deleteMany({ where: { class: { semester } } });
  await db.class.updateMany({ where: { semester }, data: { previousClassId: null } });
  await cleanEnrollmentFixtures(config);
}
beforeEach(clean);
after(async () => {
  await clean();
  await db.$disconnect();
});

type Scene = {
  api: Service;
  studentId: string;
  payerId: string;
  contractId: string;
  progressId: string;
  enrollmentId: string;
  firstStageId: string;
  secondStageId: string;
  nextSemesterId: string;
  current: string;
  /** Next semester: the following stage, and the same one again. */
  up: string;
  again: string;
  /** Another class of the same stage and semester. */
  beside: string;
};

/** A student in the first stage whose contract ends with the semester. */
async function scene(): Promise<Scene> {
  await ensureTeacherFor(config);
  const settings = {
    childMaterialCashPriceCents: null,
    adultMaterialCashPriceCents: null,
    materialCardFeeRates: Prisma.DbNull,
    childMaterialInstallments: BOOK_INSTALLMENTS,
    childMaterialInstallmentCents: 10_000,
    adultMaterialInstallments: BOOK_INSTALLMENTS,
    adultMaterialInstallmentCents: 10_000,
    materialCardFeePct: 10,
    tuitionCeilingCents: 25_000,
    maximumDiscountPct: 20,
    punctualityDiscountPct: 8,
    interestRatePctMonthly: 2,
    cancellationFeePct: 20,
  };
  await db.financeSettings.upsert({
    where: { id: "singleton" },
    create: { id: "singleton", ...settings },
    update: settings,
  });
  const catalog = await seedTwoStageCatalogFor(config);
  const next = await db.period.create({
    data: {
      name: `${config.prefix}2093.2`,
      startDate: new Date(NEXT_START),
      endDate: new Date("2093-12-15"),
    },
  });
  const room = async (
    code: string,
    place: { semesterId: string; sharedStageId: string },
  ): Promise<string> => {
    const { id } = await createRegularClassFor(config, { code, ...place });
    await db.classScheduleSlot.create({
      data: {
        classId: id,
        weekday: "MONDAY",
        startTime: new Date("1970-01-01T14:00Z"),
        endTime: new Date("1970-01-01T15:00Z"),
      },
    });
    return id;
  };
  const current = await room("current", {
    semesterId: catalog.semesterId,
    sharedStageId: catalog.firstStageId,
  });
  const beside = await room("beside", {
    semesterId: catalog.semesterId,
    sharedStageId: catalog.firstStageId,
  });
  const up = await room("up", {
    semesterId: next.id,
    sharedStageId: catalog.secondStageId,
  });
  const again = await room("again", {
    semesterId: next.id,
    sharedStageId: catalog.firstStageId,
  });
  const student = await createStudentFor(config, { suffix: "Aluna Teste" });
  const contract = await db.contract.findFirstOrThrow({ where: { studentId: student.id } });
  await db.contract.update({
    where: { id: contract.id },
    data: {
      startsOn: new Date("2093-01-01"),
      endsOn: new Date(CONTRACT_END),
      durationMonths: 6,
      monthlyAmountCents: 25_000,
      tuitionCeilingCents: 25_000,
      maximumDiscountPct: 20,
      punctualityDiscountPct: 8,
      fixedLateFeeCents: 500,
      interestRatePctMonthly: 2,
      cancellationFeePct: 20,
    },
  });
  const enrollment = await db.enrollment.create({
    data: {
      studentId: student.id,
      classId: current,
      entryDate: new Date("2093-02-10"),
      progressRecords: {
        create: { stageId: catalog.firstStageId, startDate: new Date("2093-02-10") },
      },
    },
    include: { progressRecords: true },
  });
  return {
    api: as(admin),
    studentId: student.id,
    payerId: contract.payerId,
    contractId: contract.id,
    progressId: enrollment.progressRecords[0]!.id,
    enrollmentId: enrollment.id,
    firstStageId: catalog.firstStageId,
    secondStageId: catalog.secondStageId,
    nextSemesterId: next.id,
    current,
    up,
    again,
    beside,
  };
}

type Move = NonNullable<ContinuitySaveInput["move"]>;
const goingUp = (scope: Scene): Move => ({
  sourceProgressId: scope.progressId,
  kind: "ADVANCE",
  target: { classId: scope.up },
  effectiveDate: NEXT_START,
});
type Acquisition = NonNullable<CreateMonthlyContractInput["material"]>;
const book = (stageId: string, version = BOOK_VERSION): Acquisition => ({
  stageIds: [stageId],
  category: "ADULT",
  payment: "CASH",
  installmentCount: 1,
  quoteVersion: version,
  expectedTotalCents: BOOK_CENTS,
});
const renewal = (scope: Scene, version?: string): CreateMonthlyContractInput => ({
  commandId: randomUUID(),
  renewedFromId: scope.contractId,
  studentId: scope.studentId,
  payerId: scope.payerId,
  agreedOn: TODAY,
  startsOn: "2093-07-01",
  firstDueDate: "2093-08-10",
  durationMonths: 6,
  monthlyAmountCents: 25_000,
  fixedLateFeeCents: 1200,
  interestRatePctMonthly: 1.5,
  books: [
    {
      stageId: scope.secondStageId,
      acquisitionSemester: null,
      acquisition: book(scope.secondStageId, version),
    },
  ],
});
const save = (
  scope: Scene,
  input: Omit<ContinuitySaveInput, "studentId">,
): ReturnType<Service["continuity"]["save"]> =>
  scope.api.continuity.save({ studentId: scope.studentId, ...input });
type Enrollments = Prisma.EnrollmentGetPayload<{ include: { progressRecords: true } }>[];
const enrollments = async (scope: Scene): Promise<Enrollments> =>
  db.enrollment.findMany({
    where: { studentId: scope.studentId, deletedAt: null },
    include: { progressRecords: { where: { deletedAt: null } } },
    orderBy: { entryDate: "asc" },
  });
const enrollmentCount = async (scope: Scene): Promise<number> => {
  const rows = await enrollments(scope);
  return rows.length;
};
type Board = Awaited<ReturnType<Service["semesterOrganization"]["central"]["board"]>>;
type Person = Board["people"][number];
const person = async (scope: Scene): Promise<Person | undefined> => {
  const board = await scope.api.semesterOrganization.central.board({
    semesterId: scope.nextSemesterId,
  });
  return board.people.find((item) => item.studentId === scope.studentId);
};
const confirmation = async (scope: Scene): Promise<Person["confirmation"] | undefined> => {
  const shown = await person(scope);
  return shown?.confirmation;
};

void describe("one save for class, contract and book", () => {
  void it("renews with the next class and its book, with the agreed late terms", async () => {
    const scope = await scene();
    const result = await save(scope, { move: goingUp(scope), contract: renewal(scope) });
    assert.equal(result.move?.status, "SCHEDULED");
    const contract = await db.contract.findUniqueOrThrow({
      where: { id: result.contractId! },
      include: { orders: true },
    });
    assert.equal(contract.renewedFromId, scope.contractId);
    assert.equal(contract.fixedLateFeeCents, 1200);
    assert.equal(Number(contract.interestRatePctMonthly), 1.5);
    assert.deepEqual(contract.orders.map((order) => order.kind).toSorted(), [
      "MATERIAL",
      "TUITION",
    ]);
    const [, next] = await enrollments(scope);
    assert.equal(next?.classId, scope.up);
    const after = await scope.api.continuity.read({ studentId: scope.studentId });
    assert.deepEqual(after.ownedStageIds, [scope.secondStageId]);
    assert.equal(after.studies[0]?.move?.scheduled, true);
    assert.equal(after.studies[0]?.move?.kind, "ADVANCE");
  });

  void it("keeps nothing when one part is refused", async () => {
    const scope = await scene();
    const contracts = await db.contract.count({ where: { studentId: scope.studentId } });
    await assert.rejects(
      save(scope, { move: goingUp(scope), contract: renewal(scope, "0".repeat(64)) }),
      /preço|valor/iu,
    );
    assert.equal(await enrollmentCount(scope), 1);
    assert.equal(await db.contract.count({ where: { studentId: scope.studentId } }), contracts);
    assert.equal(
      await db.enrollmentAction.count({ where: { enrollment: { studentId: scope.studentId } } }),
      0,
    );
    assert.equal(await db.semesterPlacement.count({ where: { studentId: scope.studentId } }), 0);
  });

  void it("answers the same when the same save arrives again", async () => {
    const scope = await scene();
    const input = { move: goingUp(scope), contract: renewal(scope) };
    const first = await save(scope, input);
    const second = await save(scope, input);
    assert.deepEqual(second.move, first.move);
    assert.equal(second.contractId, first.contractId);
    assert.equal(await enrollmentCount(scope), 2);
  });

  void it("refuses a book that names no contract", async () => {
    const scope = await scene();
    const line = {
      commandId: randomUUID(),
      studentId: scope.studentId,
      payer: { mode: "existing" as const, payerId: scope.payerId },
      firstDueDate: "2093-08-10",
      material: book(scope.secondStageId),
    };
    await assert.rejects(save(scope, { materials: [line] }), /não é do aluno/);
  });
  void it("renews without a class yet", async () => {
    const scope = await scene();
    const result = await save(scope, { contract: renewal(scope) });
    assert.equal(result.move, null);
    assert.ok(result.contractId);
    assert.equal(await enrollmentCount(scope), 1);
  });

  void it("adds the book to a contract that still covers the class and refuses an owned one", async () => {
    const scope = await scene();
    await db.contract.update({
      where: { id: scope.contractId },
      data: {
        endsOn: new Date("2093-12-31"),
        orders: {
          create: {
            kind: "TUITION",
            principalAmountCents: 25_000,
            startDate: new Date("2093-01-01"),
            firstDueDate: new Date("2093-01-10"),
            dueDay: 10,
            installmentCount: 1,
            createdById: admin.id,
          },
        },
      },
    });
    const line = (): NonNullable<ContinuitySaveInput["materials"]>[number] => ({
      commandId: randomUUID(),
      contractId: scope.contractId,
      firstDueDate: "2093-08-10",
      material: book(scope.secondStageId),
    });
    const result = await save(scope, { move: goingUp(scope), materials: [line()] });
    assert.equal(result.materialOrders, 1);
    assert.equal(result.contractId, null);
    await assert.rejects(save(scope, { materials: [line()] }), /já foi vendido para este aluno/u);
  });
});

void describe("the three ways to go on", () => {
  const cases = [
    { kind: "ADVANCE", room: "up", reason: "ADVANCED", day: NEXT_START },
    { kind: "REPEAT", room: "again", reason: "COMPLETED", day: NEXT_START },
    { kind: "TRANSFER", room: "beside", reason: "TRANSFERRED", day: TODAY },
  ] as const;
  for (const { kind, room, reason, day } of cases)
    void it(`records ${kind} as its own way of leaving the stage`, async () => {
      const scope = { ...(await scene()), api: as(admin, day) };
      const result = await save(scope, {
        move: {
          sourceProgressId: scope.progressId,
          kind,
          target: { classId: scope[room] },
          effectiveDate: day,
        },
      });
      assert.equal(result.move?.status, "MOVED");
      const [source, target] = await enrollments(scope);
      assert.equal(source?.exitReason, "TRANSFERRED");
      assert.equal(source?.progressRecords[0]?.endReason, reason);
      assert.equal(target?.classId, scope[room]);
      const profile = await scope.api.continuity.read({ studentId: scope.studentId });
      assert.equal(profile.studies[0]?.move?.kind, kind);
    });

  void it("changes only the class: nothing paid, owed or agreed moves", async () => {
    const scope = await scene();
    const { contractId, payerId, studentId } = scope;
    const dueDate = new Date("2093-05-01");
    const line = { amountCents: 25_000, dueDate };
    const { installments } = await db.order.create({
      data: {
        kind: "TUITION",
        contractId,
        principalAmountCents: 50_000,
        dueDay: 1,
        startDate: dueDate,
        installments: {
          create: [
            { ...line, sequenceNumber: 1 },
            { ...line, sequenceNumber: 2, dueDate: new Date("2093-06-01") },
          ],
        },
      },
      include: { installments: { orderBy: { sequenceNumber: "asc" } } },
    });
    const payment = await db.paymentEntry.create({
      data: {
        payerId,
        date: dueDate,
        amountCents: 23_000,
        method: "PIX",
        allocations: { create: { installmentId: installments[0]!.id, amountCents: 23_000 } },
      },
    });
    try {
      const read = async (): Promise<object> => {
        const ledger = await scope.api.finance.studentLedger({ studentId });
        const { charges, balances, enrollments } = ledger;
        const agreed = enrollments.map(({ classes: _classes, ...row }) => row);
        return { charges, balances, agreed };
      };
      const before = await read();
      await save(scope, {
        move: {
          sourceProgressId: scope.progressId,
          kind: "TRANSFER",
          target: { classId: scope.beside },
          effectiveDate: TODAY,
        },
      });
      assert.deepEqual(await read(), before);
    } finally {
      await db.paymentAllocation.deleteMany({ where: { paymentEntryId: payment.id } });
      await db.paymentEntry.delete({ where: { id: payment.id } });
    }
  });

  void it("refuses a kind the class contradicts, in plain words", async () => {
    const scope = await scene();
    await assert.rejects(
      save(scope, { move: { ...goingUp(scope), target: { classId: scope.again } } }),
      /mesmo|também é de/u,
    );
    await assert.rejects(
      save(scope, { move: { ...goingUp(scope), kind: "REPEAT" } }),
      /Para repetir/u,
    );
  });

  void it("moves a personalized student to the next stage in the same class", async () => {
    const scope = await scene();
    const { semesterId } = await db.class.findUniqueOrThrow({ where: { id: scope.current } });
    const { id } = await createPersonalizedClassFor(config, { code: "ppt", semesterId });
    const student = await createStudentFor(config, { suffix: "Aluno PPT" });
    const enrollment = await db.enrollment.create({
      data: {
        studentId: student.id,
        classId: id,
        entryDate: new Date("2093-02-10"),
        progressRecords: {
          create: { stageId: scope.firstStageId, startDate: new Date("2093-02-10") },
        },
      },
      include: { progressRecords: true },
    });
    await scope.api.continuity.save({
      studentId: student.id,
      move: {
        sourceProgressId: enrollment.progressRecords[0]!.id,
        kind: "ADVANCE",
        target: { classId: id },
        effectiveDate: TODAY,
      },
    });
    const progress = await db.pedagogicalProgress.findMany({
      where: { enrollmentId: enrollment.id },
      orderBy: { startDate: "asc" },
    });
    assert.deepEqual(
      progress.map((row) => [row.stageId, row.endReason]),
      [
        [scope.firstStageId, "ADVANCED"],
        [scope.secondStageId, null],
      ],
    );
  });
});

async function prepared(): Promise<Scene> {
  const scope = await scene();
  await scope.api.semesterOrganization.prepare({ semesterId: scope.nextSemesterId });
  return scope;
}

void describe("the board and the record are one decision", () => {
  void it("shows an individual move on the board, without a second proposal", async () => {
    const scope = await prepared();
    const proposed = await person(scope);
    assert.equal(proposed?.publishedAt, null);
    await save(scope, { move: goingUp(scope), contract: renewal(scope) });
    const rows = await db.semesterPlacement.findMany({
      where: { studentId: scope.studentId, deletedAt: null },
      include: { plan: true },
    });
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.plan?.classId, scope.up);
    const shown = await person(scope);
    assert.ok(shown?.publishedAt);
    assert.ok(shown.confirmation);
    assert.equal(shown.finance?.contractEnd, "2094-01-01");
  });

  void it("confirms the proposal when only the contract is renewed", async () => {
    const scope = await prepared();
    await save(scope, { contract: renewal(scope) });
    assert.ok(await confirmation(scope));
  });

  void it("arrives with the class chosen on the board", async () => {
    const scope = await prepared();
    const placement = await db.semesterPlacement.findFirstOrThrow({
      where: { studentId: scope.studentId },
    });
    const plan = await db.semesterClassPlan.create({
      data: {
        semesterId: scope.nextSemesterId,
        name: `${config.prefix}planned`,
        scheduleType: "REGULAR",
        format: "IN_PERSON",
        sharedStageId: scope.secondStageId,
        slots: [{ weekday: "TUESDAY", startTime: "09:00", endTime: "10:00" }],
        recordedById: admin.id,
      },
    });
    await db.semesterPlacement.update({
      where: { id: placement.id },
      data: { planId: plan.id, stageId: scope.secondStageId, mode: "ADVANCE" },
    });
    const { studies, classes } = await scope.api.continuity.read({ studentId: scope.studentId });
    assert.equal(studies[0]?.proposal?.classKey, plan.id);
    assert.equal(studies[0].proposal.className, plan.name);
    assert.equal(studies[0].proposal.placement.semesterId, scope.nextSemesterId);
    assert.ok(classes.some((item) => item.key === plan.id && item.classId === null));
    const result = await save(scope, {
      move: { ...goingUp(scope), target: { planId: plan.id } },
    });
    assert.equal(result.move?.status, "PLANNED");
    assert.equal(await enrollmentCount(scope), 1);
    assert.ok(await confirmation(scope));
  });
});

void describe("two people and going back", () => {
  void it("accepts one of two different moves made at once", async () => {
    const scope = await scene();
    const results = await Promise.allSettled([
      save(scope, { move: goingUp(scope) }),
      save(scope, {
        move: { ...goingUp(scope), kind: "REPEAT", target: { classId: scope.again } },
      }),
    ]);
    assert.deepEqual(results.map((item) => item.status).toSorted(), ["fulfilled", "rejected"]);
    assert.equal(await enrollmentCount(scope), 2);
    const refused = results.find((item) => item.status === "rejected");
    assert.match(String(refused?.reason), /já foi registrada/u);
  });

  void it("says the student is inactive before the move that makes them active again", async () => {
    const scope = await scene();
    const status = async (): Promise<string> => {
      const { student } = await scope.api.continuity.read({ studentId: scope.studentId });
      return student.status;
    };
    await db.student.update({ where: { id: scope.studentId }, data: { status: "INACTIVE" } });
    assert.equal(await status(), "INACTIVE");
    await save(scope, {
      move: {
        ...goingUp(scope),
        kind: "TRANSFER",
        target: { classId: scope.beside },
        effectiveDate: TODAY,
      },
    });
    assert.equal(await status(), "ACTIVE");
  });

  void it("undoes a scheduled move and gives the proposal back", async () => {
    const scope = await scene();
    await scope.api.semesterOrganization.prepare({ semesterId: scope.nextSemesterId });
    const before = await db.semesterPlacement.findFirstOrThrow({
      where: { studentId: scope.studentId },
    });
    const { move } = await save(scope, { move: goingUp(scope) });
    await scope.api.continuity.undo({
      studentId: scope.studentId,
      entryActionId: move!.entryActionId!,
    });
    const placement = await db.semesterPlacement.findUniqueOrThrow({ where: { id: before.id } });
    assert.equal(placement.publishedAt, null);
    assert.equal(placement.planId, before.planId);
    assert.equal(placement.mode, before.mode);
    assert.equal(await enrollmentCount(scope), 1);
    await save(scope, { move: goingUp(scope) });
  });

  void it("undoes a move made today and refuses once the new class has records", async () => {
    const scope = await scene();
    const move: Move = {
      sourceProgressId: scope.progressId,
      kind: "TRANSFER",
      target: { classId: scope.beside },
      effectiveDate: TODAY,
    };
    const first = await save(scope, { move });
    await scope.api.continuity.undo({
      studentId: scope.studentId,
      entryActionId: first.move!.entryActionId!,
    });
    const [back] = await enrollments(scope);
    assert.equal(back?.id, scope.enrollmentId);
    assert.equal(back?.exitDate, null);
    assert.equal(back?.progressRecords[0]?.endDate, null);

    const second = await save(scope, { move });
    const [, target] = await enrollments(scope);
    const session = await db.classSession.create({
      data: {
        classId: scope.beside,
        date: new Date(TODAY),
        startTime: new Date("1970-01-01T14:00Z"),
        endTime: new Date("1970-01-01T15:00Z"),
      },
    });
    await db.attendance.create({
      data: { enrollmentId: target!.id, classSessionId: session.id, status: "PRESENT" },
    });
    await assert.rejects(
      scope.api.continuity.undo({
        studentId: scope.studentId,
        entryActionId: second.move!.entryActionId!,
      }),
      /Já há registros/u,
    );
  });
});

void it("tells where someone without a class yet starts, and makes the first contract", async () => {
  const scope = await scene();
  const student = await createStudentFor(config, { suffix: "Aluno Novo" });
  const previous = await db.contract.findFirstOrThrow({ where: { studentId: student.id } });
  await db.contract.delete({ where: { id: previous.id } });
  const unplaced = await scope.api.continuity.read({ studentId: student.id });
  assert.equal(unplaced.entry, null);
  const plan = await db.semesterClassPlan.create({
    data: {
      semesterId: scope.nextSemesterId,
      name: `${config.prefix}first class`,
      scheduleType: "REGULAR",
      format: "IN_PERSON",
      sharedStageId: scope.firstStageId,
      slots: [{ weekday: "TUESDAY", startTime: "09:00", endTime: "10:00" }],
      recordedById: admin.id,
    },
  });
  const placed = await db.semesterPlacement.create({
    data: {
      semesterId: scope.nextSemesterId,
      studentId: student.id,
      planId: plan.id,
      stageId: scope.firstStageId,
      mode: "ENTRY",
      recordedById: admin.id,
    },
  });
  const read = await scope.api.continuity.read({ studentId: student.id });
  assert.deepEqual(
    [read.studies.length, read.entry?.stageId, read.entry?.startsOn, read.finance?.contracts],
    [0, scope.firstStageId, NEXT_START, []],
  );
  const placement = { id: placed.id, semesterId: scope.nextSemesterId };
  assert.deepEqual([read.entry?.placement, read.entry?.entryActionId], [placement, null]);
  const { renewedFromId: _first, ...contract } = renewal(scope);
  const saved = await scope.api.continuity.save({
    studentId: student.id,
    contract: { ...contract, studentId: student.id, startsOn: NEXT_START, books: [] },
  });
  assert.ok(saved.contractId);
});

void it("keeps teachers out and contracts away from who does not handle them", async () => {
  const scope = await scene();
  const teacher = as({ ...admin, id: config.teacherId, role: "TEACHER" });
  await assert.rejects(teacher.continuity.read({ studentId: scope.studentId }), /FORBIDDEN/u);
  await assert.rejects(
    teacher.continuity.save({ studentId: scope.studentId, move: goingUp(scope) }),
    /FORBIDDEN/u,
  );
});
