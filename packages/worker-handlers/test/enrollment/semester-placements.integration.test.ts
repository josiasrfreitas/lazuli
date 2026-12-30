import assert from "node:assert/strict";
import { after, beforeEach, it } from "node:test";
import { db, type Prisma } from "@lazuli/db";
import { processDueEnrollmentActions } from "../../src/enrollment/process-due-actions.js";
const PREFIX = "Semester185Worker ";
const ADMIN = "00000000-0000-0000-0000-000000185001";
const TEACHER = "00000000-0000-0000-0000-000000185002";
const due = new Date("2094-07-01T03:00:00.000Z");
const slots = [{ weekday: "MONDAY" as const, startTime: "14:00", endTime: "15:00" }];
async function clean(): Promise<void> {
  const semesters = await db.period.findMany({
    where: { name: { startsWith: PREFIX } },
    select: { id: true },
  });
  const ids = semesters.map((row) => row.id);
  await db.admissionCandidate.deleteMany({ where: { fullName: { startsWith: PREFIX } } });
  await db.semesterPlacementRevision.deleteMany({
    where: { placement: { semesterId: { in: ids } } },
  });
  await db.semesterPlacement.deleteMany({ where: { semesterId: { in: ids } } });

  await db.semesterClassPlan.deleteMany({ where: { semesterId: { in: ids } } });
  await db.enrollmentAction.deleteMany({
    where: { enrollment: { student: { fullName: { startsWith: PREFIX } } } },
  });
  await db.pedagogicalProgress.deleteMany({
    where: { enrollment: { student: { fullName: { startsWith: PREFIX } } } },
  });
  await db.attendance.deleteMany({
    where: { enrollment: { student: { fullName: { startsWith: PREFIX } } } },
  });
  await db.classSession.deleteMany({ where: { class: { semesterId: { in: ids } } } });
  await db.assessmentGrade.deleteMany({
    where: { assessment: { student: { fullName: { startsWith: PREFIX } } } },
  });
  await db.stageAssessment.deleteMany({
    where: { student: { fullName: { startsWith: PREFIX } } },
  });
  await db.enrollment.deleteMany({ where: { student: { fullName: { startsWith: PREFIX } } } });
  await db.contract.deleteMany({ where: { student: { fullName: { startsWith: PREFIX } } } });
  await db.payer.deleteMany({ where: { name: PREFIX + "Payer" } });
  await db.student.deleteMany({ where: { fullName: { startsWith: PREFIX } } });
  await db.classScheduleSlot.deleteMany({ where: { class: { semesterId: { in: ids } } } });
  await db.class.deleteMany({ where: { semesterId: { in: ids } } });
  await db.period.deleteMany({ where: { id: { in: ids } } });
  await db.stage.deleteMany({ where: { name: { startsWith: PREFIX } } });
  await db.track.deleteMany({ where: { name: { startsWith: PREFIX } } });
  await db.productLine.deleteMany({ where: { name: { startsWith: PREFIX } } });
  await db.activityEvent.deleteMany({ where: { subjectName: { startsWith: PREFIX } } });
  await db.user.deleteMany({ where: { id: { in: [ADMIN, TEACHER] } } });
}
beforeEach(clean);
after(async () => {
  await clean();
  await db.$disconnect();
});
type Fixture = {
  source: Prisma.EnrollmentGetPayload<Prisma.EnrollmentDefaultArgs>;
  sourceProgress: Prisma.PedagogicalProgressGetPayload<Prisma.PedagogicalProgressDefaultArgs>;
  target: Prisma.EnrollmentGetPayload<Prisma.EnrollmentDefaultArgs>;
  entry: Prisma.EnrollmentActionGetPayload<Prisma.EnrollmentActionDefaultArgs>;
  exit: Prisma.EnrollmentActionGetPayload<Prisma.EnrollmentActionDefaultArgs>;
  placement: Prisma.SemesterPlacementGetPayload<Prisma.SemesterPlacementDefaultArgs>;
  student: Prisma.StudentGetPayload<Prisma.StudentDefaultArgs>;
  next: Prisma.PeriodGetPayload<Prisma.PeriodDefaultArgs>;
};
async function fixture(): Promise<Fixture> {
  await db.user.createMany({
    data: [
      {
        id: ADMIN,
        name: PREFIX + "Admin",
        email: "semester185worker-admin@example.com",
        role: "ADMIN",
      },
      {
        id: TEACHER,
        name: PREFIX + "Teacher",
        email: "semester185worker-teacher@example.com",
        role: "TEACHER",
      },
    ],
  });
  const line = await db.productLine.create({
    data: { key: "semester185worker", name: PREFIX + "Line" },
  });
  const track = await db.track.create({ data: { name: PREFIX + "Track", productLineId: line.id } });
  const stage = await db.stage.create({
    data: { trackId: track.id, internalCode: "W1", name: PREFIX + "Stage", sequence: 1 },
  });
  const old = await db.period.create({
    data: {
      name: PREFIX + "2094.1",
      startDate: new Date("2094-01-01"),
      endDate: new Date("2094-06-30"),
    },
  });
  const next = await db.period.create({
    data: {
      name: PREFIX + "2094.2",
      startDate: new Date("2094-07-01"),
      endDate: new Date("2094-12-31"),
    },
  });
  const makeClass = (
    semesterId: string,
    key: string,
  ): Promise<Prisma.ClassGetPayload<Prisma.ClassDefaultArgs>> =>
    db.class.create({
      data: {
        semesterId,
        teacherId: TEACHER,
        scheduleType: "PERSONALIZED",
        format: "ONLINE",
        year: 2094,
        capacity: 25,
        internalCode: PREFIX + key,
        portalClassName: PREFIX + key,
        scheduleSlots: {
          create: [
            {
              weekday: "MONDAY",
              startTime: new Date("1970-01-01T14:00:00Z"),
              endTime: new Date("1970-01-01T15:00:00Z"),
            },
          ],
        },
      },
    });
  const sourceClass = await makeClass(old.id, "source");
  const targetClass = await makeClass(next.id, "target");
  const student = await db.student.create({
    data: {
      fullName: PREFIX + "Student",
      contracts: {
        create: {
          startsOn: old.startDate,
          endsOn: next.endDate,
          payer: { create: { name: PREFIX + "Payer" } },
        },
      },
    },
  });
  const plan = await db.semesterClassPlan.create({
    data: {
      semesterId: next.id,
      name: PREFIX + "Plan",
      scheduleType: "PERSONALIZED",
      format: "ONLINE",
      teacherId: TEACHER,
      slots,
      classId: targetClass.id,
      recordedById: ADMIN,
    },
  });

  return db.$transaction(async (database) => {
    const source = await database.enrollment.create({
      data: { studentId: student.id, classId: sourceClass.id, entryDate: old.startDate },
    });
    const sourceProgress = await database.pedagogicalProgress.create({
      data: { enrollmentId: source.id, stageId: stage.id, startDate: old.startDate },
    });
    const exit = await database.enrollmentAction.create({
      data: {
        enrollmentId: source.id,
        kind: "EXIT",
        status: "SCHEDULED",
        exitReason: "TRANSFERRED",
        effectiveDate: next.startDate,
        recordedById: ADMIN,
      },
    });
    const target = await database.enrollment.create({
      data: {
        studentId: student.id,
        classId: targetClass.id,
        entryDate: next.startDate,
        progressRecords: { create: { stageId: stage.id, startDate: next.startDate } },
      },
    });
    const entry = await database.enrollmentAction.create({
      data: {
        enrollmentId: target.id,
        sourceEnrollmentId: source.id,
        kind: "ENTRY",
        status: "SCHEDULED",
        effectiveDate: next.startDate,
        recordedById: ADMIN,
      },
    });
    const placement = await database.semesterPlacement.create({
      data: {
        semesterId: next.id,
        studentId: student.id,
        planId: plan.id,
        trackId: track.id,
        stageId: stage.id,
        mode: "CONTINUE",
        sourceEnrollmentId: source.id,
        sourceProgressId: sourceProgress.id,
        recordedById: ADMIN,
        publishedAt: new Date("2094-06-02"),
        publishedById: ADMIN,
        continuity: "STAY",
        publishedEvidence: { manualContinuity: true },
        enrollmentId: target.id,
        entryActionId: entry.id,
        sourceExitActionId: exit.id,
      },
    });
    return { source, sourceProgress, target, entry, exit, placement, student, next };
  });
}
type DueEntry = Prisma.EnrollmentGetPayload<{
  include: { actions: true; progressRecords: true; student: true };
}>;

/** A concluded student with an entry that is due, scheduled with or without staff's note. */
async function applyConcludedEntry(justification: string | null): Promise<DueEntry> {
  const data = await fixture();
  const { id: studentId } = await db.student.create({
    data: { fullName: PREFIX + "Closed before entry", status: "COMPLETED" },
  });
  const payer = await db.payer.findFirstOrThrow({ where: { name: PREFIX + "Payer" } });
  await db.contract.create({
    data: {
      studentId,
      payerId: payer.id,
      startsOn: data.next.startDate,
      endsOn: data.next.endDate,
    },
  });
  const scheduled = await db.enrollment.create({
    data: {
      studentId,
      classId: data.target.classId,
      entryDate: data.next.startDate,
      actions: {
        create: {
          kind: "ENTRY",
          status: "SCHEDULED",
          effectiveDate: data.next.startDate,
          recordedById: ADMIN,
          justification,
        },
      },
      progressRecords: {
        create: { stageId: data.sourceProgress.stageId, startDate: data.next.startDate },
      },
    },
  });
  await db.$transaction((database) => processDueEnrollmentActions({ database, now: due }));
  return db.enrollment.findUniqueOrThrow({
    where: { id: scheduled.id, deletedAt: {} },
    include: { actions: true, progressRecords: true, student: true },
  });
}

void it("brings a concluded student back only when staff scheduled the entry as a return", async () => {
  const result = await applyConcludedEntry("Retorno do aluno, que estava como Concluído.");
  assert.equal(result.deletedAt, null);
  assert.equal(result.actions[0]?.status, "APPLIED");
  assert.equal(result.student.status, "ACTIVE");
});

void it("withdraws an entry scheduled before the student left and asks staff to review it", async () => {
  const result = await applyConcludedEntry(null);
  assert.ok(result.deletedAt);
  assert.ok(result.progressRecords[0]?.deletedAt);
  assert.equal(result.actions[0]?.status, "CANCELLED");
  assert.equal(result.student.status, "COMPLETED");
  const event = await db.activityEvent.findFirstOrThrow({
    where: { subjectId: result.studentId, action: "enrollment.entryRequiresReview" },
  });
  assert.match(event.description ?? "", /coloque-o na turma de novo/);
});

void it("applies the paired next-semester movement as TRANSFERRED once, only on its school-local effective date", async () => {
  const data = await fixture();
  assert.equal(
    await db.$transaction((database) =>
      processDueEnrollmentActions({ database, now: new Date("2094-07-01T02:59:59Z") }),
    ),
    0,
  );
  const source = await db.enrollment.findUniqueOrThrow({ where: { id: data.source.id } });
  assert.equal(source.exitDate, null);
  assert.equal(
    await db.$transaction((database) => processDueEnrollmentActions({ database, now: due })),
    2,
  );
  const transferred = await db.enrollment.findUniqueOrThrow({ where: { id: data.source.id } });
  assert.equal(transferred.exitReason, "TRANSFERRED");
  const progress = await db.pedagogicalProgress.findUniqueOrThrow({
    where: { id: data.sourceProgress.id },
  });
  assert.equal(progress.endReason, "TRANSFERRED");
  const entry = await db.enrollmentAction.findUniqueOrThrow({ where: { id: data.entry.id } });
  assert.equal(entry.status, "APPLIED");
  assert.equal(
    await db.$transaction((database) => processDueEnrollmentActions({ database, now: due })),
    0,
  );
});

void it("returns a cross-semester regular continuation to review before applying either movement", async () => {
  const data = await fixture();
  await db.class.updateMany({
    where: { id: { in: [data.source.classId, data.target.classId] } },
    data: { scheduleType: "REGULAR", sharedStageId: data.sourceProgress.stageId },
  });
  assert.equal(
    await db.$transaction((database) => processDueEnrollmentActions({ database, now: due })),
    0,
  );
  const source = await db.enrollment.findUniqueOrThrow({ where: { id: data.source.id } });
  assert.equal(source.exitDate, null);
  const history = await db.semesterPlacementRevision.findFirstOrThrow({
    where: { placementId: data.placement.id },
  });
  assert.match(history.reason ?? "", /Continuidade no mesmo estágio exige origem e destino PPT/u);
  assert.equal(await db.enrollment.count({ where: { id: data.target.id } }), 0);
  assert.equal(
    await db.enrollmentAction.count({
      where: { id: { in: [data.entry.id, data.exit.id] }, status: "CANCELLED" },
    }),
    2,
  );
});

void it("keeps a published exit and entry atomic when the movement straddles the due-action batch boundary", async () => {
  const data = await fixture();
  const students = await db.student.createManyAndReturn({
    data: Array.from({ length: 99 }, (_unused, index) => ({
      fullName: `${PREFIX}Batch ${index}`,
      status: "INTAKE" as const,
    })),
  });
  const payer = await db.payer.findFirstOrThrow({ where: { name: PREFIX + "Payer" } });
  await db.contract.createMany({
    data: students.map((student) => ({
      studentId: student.id,
      payerId: payer.id,
      startsOn: data.next.startDate,
      endsOn: data.next.endDate,
    })),
  });
  const enrollments = await db.$transaction(async (database) => {
    const rows = await database.enrollment.createManyAndReturn({
      data: students.map((student) => ({
        studentId: student.id,
        classId: data.target.classId,
        entryDate: data.next.startDate,
      })),
    });
    await database.pedagogicalProgress.createMany({
      data: rows.map((enrollment) => ({
        enrollmentId: enrollment.id,
        stageId: data.sourceProgress.stageId,
        startDate: data.next.startDate,
      })),
    });
    return rows;
  });
  await db.enrollmentAction.createMany({
    data: enrollments.map((enrollment) => ({
      enrollmentId: enrollment.id,
      kind: "ENTRY",
      status: "SCHEDULED",
      effectiveDate: data.next.startDate,
      createdAt: new Date("2094-06-01"),
      recordedById: ADMIN,
    })),
  });
  await db.enrollmentAction.update({
    where: { id: data.exit.id },
    data: { createdAt: new Date("2094-06-02") },
  });
  await db.enrollmentAction.update({
    where: { id: data.entry.id },
    data: { createdAt: new Date("2094-06-03") },
  });

  const count = await db.$transaction(
    (database) => processDueEnrollmentActions({ database, now: due }),
    { timeout: 30_000 },
  );
  assert.equal(count, 101);
  assert.equal(
    await db.student.count({
      where: { id: { in: students.map((student) => student.id) }, status: "ACTIVE" },
    }),
    students.length,
  );
  const pair = await db.enrollmentAction.findMany({
    where: { id: { in: [data.entry.id, data.exit.id] } },
  });
  assert.deepEqual(
    pair.map((action) => action.status),
    ["APPLIED", "APPLIED"],
  );
  assert.equal(
    await db.$transaction((database) => processDueEnrollmentActions({ database, now: due })),
    0,
  );
  assert.equal(await db.enrollment.count({ where: { id: data.target.id } }), 1);
  const source = await db.enrollment.findUniqueOrThrow({ where: { id: data.source.id } });
  assert.equal(source.exitReason, "TRANSFERRED");
  assert.equal(
    await db.semesterPlacementRevision.count({
      where: { placementId: data.placement.id, action: "REQUIRES_REVIEW" },
    }),
    0,
  );
});

const followOwnClass = async (data: Fixture): Promise<void> => {
  await db.class.update({
    where: { id: data.target.classId },
    data: { previousClassId: data.source.classId },
  });
};

void it("applies the published successor on its date without a paid book or full contract coverage", async () => {
  const data = await fixture();
  await followOwnClass(data);
  await db.contract.updateMany({
    where: { studentId: data.student.id },
    data: { endsOn: new Date("2094-08-01") },
  });
  await db.$transaction((database) => processDueEnrollmentActions({ database, now: due }));
  const row = await db.semesterPlacement.findUniqueOrThrow({
    where: { id: data.placement.id },
    include: { entryAction: true, sourceEnrollment: true, revisions: true },
  });
  assert.ok(row.publishedAt);
  assert.equal(row.entryAction?.status, "APPLIED");
  assert.equal(row.sourceEnrollment?.exitReason, "TRANSFERRED");
  assert.deepEqual(row.revisions, []);
});

const lowGrades = async (data: Fixture): Promise<void> => {
  const assessment = await db.stageAssessment.create({
    data: {
      studentId: data.student.id,
      stageId: data.sourceProgress.stageId,
      startedOn: new Date("2094-02-01"),
      createdById: ADMIN,
      grades: {
        create: (["BLOCK_ONE", "BLOCK_TWO"] as const).flatMap((phase) =>
          (["ORAL", "LISTENING", "WRITTEN", "PARTICIPATION"] as const).map((competence) => ({
            phase,
            competence,
            score: 10,
            assessedOn: new Date("2094-03-01"),
            recordedById: ADMIN,
          })),
        ),
      },
    },
  });
  await db.pedagogicalProgress.update({
    where: { id: data.sourceProgress.id },
    data: { assessmentId: assessment.id },
  });
};
const missedClass = async (data: Fixture): Promise<void> => {
  const date = new Date("2094-03-01");
  await db.classSession.create({
    data: {
      classId: data.source.classId,
      date,
      startTime: new Date("1970-01-01T14:00:00Z"),
      endTime: new Date("1970-01-01T15:00:00Z"),
      attendanceConfirmedAt: date,
      attendanceRows: { create: { enrollmentId: data.source.id, status: "ABSENT" } },
    },
  });
};
const exitRisk = async (data: Fixture): Promise<void> => {
  await db.semesterPlacement.update({
    where: { id: data.placement.id },
    data: { exitRiskActive: true },
  });
};
for (const [reason, signal] of [
  ["Notas insuficientes", lowGrades],
  ["Frequência baixa", missedClass],
  ["Risco de saída", exitRisk],
] as const)
  void it(`still returns the published successor to review for "${reason}"`, async () => {
    const data = await fixture();
    await followOwnClass(data);
    await signal(data);
    await db.$transaction((database) => processDueEnrollmentActions({ database, now: due }));
    const revision = await db.semesterPlacementRevision.findFirstOrThrow({
      where: { placementId: data.placement.id },
    });
    assert.equal(revision.reason, reason);
    const source = await db.enrollment.findUniqueOrThrow({ where: { id: data.source.id } });
    assert.equal(source.exitDate, null);
  });

for (const [change, endsOn] of [
  ["shortened", new Date("2094-08-01")],
  ["lost", new Date("2094-06-30")],
] as const)
  void it(`applies a published entry on its date when the contract was ${change} afterwards`, async () => {
    const data = await fixture();
    await db.contract.updateMany({ where: { studentId: data.student.id }, data: { endsOn } });
    await db.$transaction((database) => processDueEnrollmentActions({ database, now: due }));
    const row = await db.semesterPlacement.findUniqueOrThrow({
      where: { id: data.placement.id },
      include: { entryAction: true, sourceEnrollment: true, enrollment: true },
    });
    assert.ok(row.publishedAt);
    assert.equal(row.entryAction?.status, "APPLIED");
    assert.equal(row.enrollment?.deletedAt, null);
    assert.equal(row.sourceEnrollment?.exitReason, "TRANSFERRED");
  });

void it("applies a published repeat whose source stage has no grade or decision", async () => {
  const data = await fixture();
  await db.semesterPlacement.update({ where: { id: data.placement.id }, data: { mode: "REPEAT" } });
  assert.equal(
    await db.$transaction((database) => processDueEnrollmentActions({ database, now: due })),
    2,
  );
  const row = await db.semesterPlacement.findUniqueOrThrow({ where: { id: data.placement.id } });
  assert.ok(row.publishedAt);
  const entry = await db.enrollmentAction.findUniqueOrThrow({ where: { id: data.entry.id } });
  assert.equal(entry.status, "APPLIED");
});

void it("returns a published repeat to review once a grade exists without a confirmed decision", async () => {
  const data = await fixture();
  await db.semesterPlacement.update({ where: { id: data.placement.id }, data: { mode: "REPEAT" } });
  const assessment = await db.stageAssessment.create({
    data: {
      studentId: data.student.id,
      stageId: data.sourceProgress.stageId,
      startedOn: new Date("2094-02-01"),
      createdById: ADMIN,
      grades: {
        create: {
          phase: "BLOCK_ONE",
          competence: "ORAL",
          score: 50,
          assessedOn: new Date("2094-03-01"),
          recordedById: ADMIN,
        },
      },
    },
  });
  await db.pedagogicalProgress.update({
    where: { id: data.sourceProgress.id },
    data: { assessmentId: assessment.id },
  });
  assert.equal(
    await db.$transaction((database) => processDueEnrollmentActions({ database, now: due })),
    0,
  );
  const revision = await db.semesterPlacementRevision.findFirstOrThrow({
    where: { placementId: data.placement.id },
  });
  assert.match(revision.reason ?? "", /Confirmação de repetência pendente/u);
  const source = await db.enrollment.findUniqueOrThrow({ where: { id: data.source.id } });
  assert.equal(source.exitDate, null);
});

void it("applies an entry the team published knowing the contract was missing", async () => {
  const data = await fixture();
  await db.contract.deleteMany({ where: { studentId: data.student.id } });
  await db.semesterPlacement.update({
    where: { id: data.placement.id },
    data: { publishedEvidence: { contractStatus: "MISSING" } },
  });
  await db.$transaction((database) => processDueEnrollmentActions({ database, now: due }));
  const row = await db.semesterPlacement.findUniqueOrThrow({
    where: { id: data.placement.id },
    include: { entryAction: true, sourceEnrollment: true },
  });
  assert.ok(row.publishedAt);
  assert.equal(row.entryAction?.status, "APPLIED");
  assert.equal(row.sourceEnrollment?.exitReason, "TRANSFERRED");
});

for (const [mode, reason] of [
  ["CONTINUE", "TRANSFERRED"],
  ["REPEAT", "COMPLETED"],
  ["ADVANCE", "ADVANCED"],
] as const)
  void it(`applies a ${mode} decided with the student on its day, whatever the signals`, async () => {
    const data = await fixture();
    await db.class.updateMany({
      where: { id: { in: [data.source.classId, data.target.classId] } },
      data: { scheduleType: "REGULAR", sharedStageId: data.sourceProgress.stageId },
    });
    await db.semesterPlacement.update({
      where: { id: data.placement.id },
      data: { mode, publishedEvidence: { individualMove: true }, exitRiskActive: true },
    });
    assert.equal(
      await db.$transaction((database) => processDueEnrollmentActions({ database, now: due })),
      2,
    );
    const progress = await db.pedagogicalProgress.findUniqueOrThrow({
      where: { id: data.sourceProgress.id },
    });
    assert.equal(progress.endReason, reason);
    const placement = await db.semesterPlacement.findUniqueOrThrow({
      where: { id: data.placement.id },
    });
    assert.ok(placement.publishedAt);
  });
