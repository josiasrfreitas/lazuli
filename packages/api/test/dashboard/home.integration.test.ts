import { readCatalogExport } from "../../src/catalog/generate.js";
import assert from "node:assert/strict";
import { after, beforeEach, it } from "node:test";
import { db, Prisma } from "@lazuli/db";
import { meetingsBetween } from "../../src/teachers/schedule.js";
import { HOME_GROUPS, HOME_PREVIEW_SIZE } from "../../src/dashboard/home-model.js";
import {
  caller,
  ADMIN,
  TEACHER,
  OTHER_TEACHER,
  TEST_PREFIX,
  cleanDashboardDatabase,
  ensureDashboardUsers,
  seedClass,
  seedDashboardCatalog,
  seedSession,
  seedStudent,
} from "../support/dashboard-test-support.js";

const NOW = new Date("2084-03-10T18:00:00Z"); // 15:00 school time; fixtures end at 16:00.
async function cleanHomeEnrollments(): Promise<void> {
  const where = { student: { fullName: { startsWith: TEST_PREFIX } } };
  await db.$transaction(async (transaction) => {
    await transaction.pedagogicalProgress.deleteMany({ where: { enrollment: where } });
    await transaction.enrollment.deleteMany({ where });
  });
}
void beforeEach(async () => {
  await cleanHomeEnrollments();
  await cleanDashboardDatabase();
  await ensureDashboardUsers();
});
void after(async () => {
  await cleanHomeEnrollments();
  await cleanDashboardDatabase();
  await db.$disconnect();
});

void it("lists only active undeleted students and keeps pagination counts exact", async () => {
  const before = await caller(ADMIN, NOW).dashboard.pending({ kind: "students", page: 1 });
  const ids: string[] = [];
  for (let index = 0; index < 13; index++)
    ids.push(await seedStudent({ suffix: `Home ${index}`, createdAt: NOW }));
  await seedStudent({ suffix: "Home inactive", status: "INACTIVE", createdAt: NOW });
  const removed = await seedStudent({ suffix: "Home removed", createdAt: NOW });
  await db.student.update({ where: { id: removed }, data: { deletedAt: NOW } });
  const result = await caller(ADMIN, NOW).dashboard.pending({ kind: "students", page: 1 });
  assert.equal(result.total, before.total + 13);
  assert.equal(result.items.length, 12);
  const last = await caller(ADMIN, NOW).dashboard.pending({
    kind: "students",
    page: Math.ceil(result.total / 12),
  });
  assert.equal(last.total, result.total);
  assert.equal(
    last.items.some((row) => row.id === removed),
    false,
  );
  assert.equal(
    result.items.some((row) => row.title.includes("inactive")),
    false,
  );
  const own = [...result.items, ...last.items].find((row) => ids.includes(row.id));
  assert.ok(own);
  assert.deepEqual(own.action, { kind: "link", href: `/alunos/${own.id}` });
});
void it("keeps one departure item until every affected class has a successor", async () => {
  const catalog = await seedDashboardCatalog();
  const first = await seedClass({ code: "Departure first", teacherId: TEACHER.id, ...catalog });
  const second = await seedClass({ code: "Departure second", teacherId: TEACHER.id, ...catalog });
  await seedClass({ code: "Other teacher", teacherId: OTHER_TEACHER.id, ...catalog });
  await db.teacherProfile.create({
    data: { userId: TEACHER.id, departureDate: new Date("2084-03-25") },
  });

  const early = await caller(ADMIN, new Date("2084-03-09T18:00:00Z")).dashboard.pending({
    kind: "coverage",
    page: 1,
  });
  assert.equal(
    early.items.some((item) => item.id === `teacher:${TEACHER.id}`),
    false,
  );

  const pending = await caller(ADMIN, NOW).dashboard.pending({ kind: "coverage", page: 1 });
  const item = pending.items.find((row) => row.id === `teacher:${TEACHER.id}`);
  assert.ok(item);
  assert.equal(item.detail, "2 turmas precisam de docente");
  assert.equal(item.date, "2084-03-25");
  assert.deepEqual(item.action, {
    kind: "link",
    href: `/turmas?professor=${TEACHER.id}&estado=ACTIVE`,
  });

  const afterDeparture = new Date("2084-03-26T18:00:00Z");
  const filtered = await caller(ADMIN, afterDeparture).classes.list({
    teacherIds: [TEACHER.id],
    statuses: ["ACTIVE"],
  });
  assert.deepEqual(filtered.rows.map((row) => row.id).toSorted(), [first, second].toSorted());
  const options = await caller(ADMIN, afterDeparture).classes.formOptions();
  assert.equal(
    options.filterTeachers.some((teacher) => teacher.id === TEACHER.id),
    true,
  );

  await db.classTeacherAssignment.create({
    data: { classId: first, teacherId: OTHER_TEACHER.id, effectiveDate: new Date("2084-03-25") },
  });
  const partial = await caller(ADMIN, afterDeparture).dashboard.pending({
    kind: "coverage",
    page: 1,
  });
  assert.equal(
    partial.items.find((row) => row.id === `teacher:${TEACHER.id}`)?.detail,
    "1 turma precisa de docente",
  );
  await db.classTeacherAssignment.create({
    data: { classId: second, teacherId: OTHER_TEACHER.id, effectiveDate: new Date("2084-03-25") },
  });
  const resolved = await caller(ADMIN, afterDeparture).dashboard.pending({
    kind: "coverage",
    page: 1,
  });
  assert.equal(
    resolved.items.some((row) => row.id === `teacher:${TEACHER.id}`),
    false,
  );
  await assert.rejects(
    caller(TEACHER, NOW).dashboard.pending({ kind: "coverage", page: 1 }),
    /FORBIDDEN/u,
  );
});
void it("keeps future and historical enrollments out of first-allocation work across semester rollover", async () => {
  const catalog = await seedDashboardCatalog();
  const classId = await seedClass({ code: "Home Enrollment", teacherId: TEACHER.id, ...catalog });
  const studentId = await seedStudent({ suffix: "Home enrollment", createdAt: NOW });
  const enrollment = await db.enrollment.create({
    data: {
      studentId,
      classId,
      entryDate: new Date("2084-04-01"),
      progressRecords: { create: { stageId: catalog.stageId, startDate: new Date("2084-04-01") } },
    },
  });
  const future = await caller(ADMIN, NOW).dashboard.pending({ kind: "students", page: 1 });
  assert.equal(
    future.items.some((item) => item.id === studentId),
    false,
  );
  await db.$transaction(async (transaction) => {
    await transaction.enrollment.update({
      where: { id: enrollment.id },
      data: { entryDate: new Date("2084-02-01") },
    });
    await transaction.pedagogicalProgress.updateMany({
      where: { enrollmentId: enrollment.id },
      data: {
        startDate: new Date("2084-02-01"),
        endDate: new Date("2084-03-10"),
        endReason: "DROPPED",
      },
    });
    await transaction.enrollment.update({
      where: { id: enrollment.id },
      data: {
        entryDate: new Date("2084-02-01"),
        exitDate: new Date("2084-03-10"),
        exitReason: "DROPPED",
      },
    });
  });
  const ended = await caller(ADMIN, NOW).dashboard.pending({ kind: "students", page: 1 });
  assert.equal(ended.total, future.total);
  assert.equal(
    ended.items.some((item) => item.id === studentId),
    false,
  );
  const unallocated = await seedStudent({ suffix: "Home first allocation", createdAt: NOW });
  const rollover = await caller(ADMIN, new Date("2084-07-01T03:00:00Z")).dashboard.pending({
    kind: "students",
    page: 1,
    pageSize: 12,
  });
  assert.equal(rollover.total, future.total + 1);
  assert.equal(
    rollover.items.some((item) => item.id === studentId),
    false,
  );
  assert.equal(
    rollover.items.some((item) => item.id === unallocated),
    true,
  );
  await cleanHomeEnrollments();
});
void it("keeps only current first entries on the home queue while the next period has no dates", async () => {
  const studentId = await seedStudent({ suffix: "Home undated intake", createdAt: NOW });
  await db.student.update({ where: { id: studentId }, data: { status: "INTAKE" } });
  const dashboard = caller(ADMIN, NOW).dashboard;
  const input = { kind: "students", page: 1, pageSize: 12 } as const;
  const before = await dashboard.pending(input);
  assert.ok(before.items.some((item) => item.id === studentId));
  await db.undatedStudentIntake.create({
    data: { studentId, requestedOn: NOW, recordedById: ADMIN.id },
  });
  const after = await dashboard.pending(input);
  assert.equal(after.total, before.total - 1);
  assert.ok(after.items.every((item) => item.id !== studentId));
});

void it("keeps future entry off the home queue until its intention is removed", async () => {
  const catalog = await seedDashboardCatalog();
  const stage = await db.stage.findUniqueOrThrow({ where: { id: catalog.stageId } });
  const studentId = await seedStudent({ suffix: "Home proposed destination", createdAt: NOW });
  const before = await caller(ADMIN, NOW).dashboard.pending({ kind: "students", page: 1 });
  const futurePeriod = await db.period.create({
    data: {
      name: `${TEST_PREFIX}2084.2`,
      startDate: new Date("2084-07-01T00:00:00.000Z"),
      endDate: new Date("2084-12-31T00:00:00.000Z"),
    },
  });
  const plan = await db.semesterClassPlan.create({
    data: {
      semesterId: futurePeriod.id,
      name: `${TEST_PREFIX}First class`,
      scheduleType: "REGULAR",
      format: "IN_PERSON",
      sharedStageId: stage.id,
      slots: [],
      recordedById: ADMIN.id,
    },
  });
  const placement = await db.semesterPlacement.create({
    data: {
      semesterId: futurePeriod.id,
      studentId,
      trackId: stage.trackId,
      mode: "ENTRY",
      planId: plan.id,
      recordedById: ADMIN.id,
    },
  });
  try {
    const proposed = await caller(ADMIN, NOW).dashboard.pending({ kind: "students", page: 1 });
    assert.equal(proposed.total, before.total - 1);
    assert.equal(
      proposed.items.some((item) => item.id === studentId),
      false,
    );
    await db.semesterPlacement.update({ where: { id: placement.id }, data: { planId: null } });
    const withoutClass = await caller(ADMIN, NOW).dashboard.pending({ kind: "students", page: 1 });
    assert.equal(withoutClass.total, before.total - 1);
    assert.equal(
      withoutClass.items.some((item) => item.id === studentId),
      false,
    );
    await db.semesterPlacement.delete({ where: { id: placement.id } });
    const restored = await caller(ADMIN, NOW).dashboard.pending({ kind: "students", page: 1 });
    assert.equal(restored.total, before.total);
    assert.equal(
      restored.items.some((item) => item.id === studentId),
      true,
    );
  } finally {
    await db.semesterPlacement.deleteMany({ where: { id: placement.id } });
    await db.semesterClassPlan.delete({ where: { id: plan.id } });
  }
});

void it("does not confuse confirmed attendance with the completed class record or flag unfinished lessons", async () => {
  const catalog = await seedDashboardCatalog();
  const classId = await seedClass({ code: "Home Records", teacherId: TEACHER.id, ...catalog });
  const ended = await seedSession({ classId, date: "2084-03-09", attendanceConfirmedAt: NOW });
  const running = await seedSession({ classId, date: "2084-03-10" });
  const cancelled = await seedSession({ classId, date: "2084-03-08", status: "CANCELLED" });
  const removed = await seedSession({ classId, date: "2084-03-07" });
  await db.classSession.update({ where: { id: removed }, data: { deletedAt: NOW } });
  const pending = await caller(ADMIN, NOW).dashboard.pending({ kind: "lessons", page: 1 });
  const own = pending.items.filter((item) => item.title.startsWith(TEST_PREFIX));
  assert.deepEqual(
    own.map((item) => item.id),
    [ended],
  );
  assert.deepEqual(own[0]?.action, { kind: "lesson", id: ended });
  const afterEnd = await caller(ADMIN, new Date("2084-03-10T19:00:00Z")).dashboard.pending({
    kind: "lessons",
    page: 1,
  });
  assert.equal(
    afterEnd.items.some((item) => item.id === running),
    true,
  );
  assert.equal(
    afterEnd.items.some((item) => item.id === cancelled || item.id === removed),
    false,
  );
});

void it("composes the school overview and keeps unallocated cash distinct from agreements", async () => {
  const baseline = await caller(ADMIN, NOW).dashboard.business();
  const studentId = await seedStudent({ suffix: "Home business", createdAt: NOW });
  const payer = await db.payer.create({ data: { name: `${TEST_PREFIX}Home payer` } });
  try {
    const original = await db.contract.create({
      data: { studentId, payerId: payer.id, agreedOn: new Date("2084-03-01") },
    });
    await db.contract.create({
      data: {
        studentId,
        payerId: payer.id,
        agreedOn: new Date("2084-03-02"),
        renewedFromId: original.id,
      },
    });
    await db.paymentEntry.createMany({
      data: [
        { payerId: payer.id, date: new Date("2084-03-10"), amountCents: 12500, method: "PIX" },
        { payerId: payer.id, date: new Date("2084-03-11"), amountCents: 99900, method: "PIX" },
        {
          payerId: payer.id,
          date: new Date("2084-03-10"),
          amountCents: 88800,
          method: "PIX",
          deletedAt: NOW,
        },
      ],
    });
    const business = await caller(ADMIN, NOW).dashboard.business();
    assert.equal(business.receivedCents, baseline.receivedCents + 12500);
    assert.equal(business.newContracts, baseline.newContracts + 1);
    assert.equal(business.renewals, baseline.renewals + 1);
    const home = await caller(ADMIN, NOW).dashboard.home();
    assert.equal(home.today, "2084-03-10");
    assert.equal(home.canViewFinance, true);
    assert.deepEqual(
      home.groups.map((group) => group.kind),
      HOME_GROUPS,
    );
    assert.equal(
      home.groups
        .find((group) => group.kind === "contracts")
        ?.items.some((item) => item.id === studentId),
      false,
    );
    assert.equal(home.agenda.total, 0);
  } finally {
    await db.paymentEntry.deleteMany({ where: { payerId: payer.id } });
    await db.contract.deleteMany({ where: { payerId: payer.id, renewedFromId: { not: null } } });
    await db.contract.deleteMany({ where: { payerId: payer.id } });
    await db.payer.delete({ where: { id: payer.id } });
  }
});

void it("counts attended class and individual experimental lessons in the value, comparison, and series", async () => {
  const before = await caller(ADMIN, NOW).dashboard.home();
  const baseline = before.school.trials;
  const catalog = await seedDashboardCatalog();
  const classId = await seedClass({ code: "Home experiments", teacherId: TEACHER.id, ...catalog });
  const trialSessions = new Map<string, string>();
  for (const date of ["2084-03-01", "2084-02-01", "2084-03-05"])
    trialSessions.set(date, await seedSession({ classId, date }));
  const candidate = await db.admissionCandidate.create({
    data: {
      fullName: `${TEST_PREFIX}Home experiments`,
      email: "home-experiments@example.com",
      recordedById: ADMIN.id,
    },
  });
  const visit = (
    kind: "TRIAL" | "INTRODUCTION" | "PLACEMENT",
    date: string,
  ): Prisma.EntryVisitCreateManyInput => {
    const classReference =
      kind === "TRIAL" ? { classId, classSessionId: trialSessions.get(date)! } : {};
    const teacherReference = kind === "INTRODUCTION" ? { teacherId: TEACHER.id } : {};
    return {
      candidateId: candidate.id,
      kind,
      date: new Date(date),
      startTime: new Date("1970-01-01T10:00:00Z"),
      endTime: new Date("1970-01-01T11:00:00Z"),
      format: "IN_PERSON",
      recordedById: ADMIN.id,
      ...classReference,
      ...teacherReference,
    };
  };
  try {
    await db.entryVisit.createMany({
      data: [
        { ...visit("TRIAL", "2084-03-01"), status: "ATTENDED" },
        { ...visit("INTRODUCTION", "2084-03-02"), status: "ATTENDED" },
        { ...visit("TRIAL", "2084-02-01"), status: "ATTENDED" },
        { ...visit("INTRODUCTION", "2084-02-02"), status: "ATTENDED" },
        { ...visit("INTRODUCTION", "2084-02-11"), status: "ATTENDED" },
        { ...visit("PLACEMENT", "2084-03-03"), status: "ATTENDED" },
        {
          ...visit("INTRODUCTION", "2084-03-04"),
          status: "CANCELLED",
          cancellationReason: "Compromisso cancelado",
        },
        { ...visit("TRIAL", "2084-03-05"), status: "ABSENT" },
        { ...visit("INTRODUCTION", "2084-03-06"), status: "ATTENDED", deletedAt: NOW },
      ],
    });
    const after = await caller(ADMIN, NOW).dashboard.home();
    const result = after.school.trials;
    assert.equal(result.value, baseline.value + 2);
    assert.equal(result.previous, baseline.previous + 2);
    assert.equal(
      result.series.find((row) => row.month === "2084-02")?.value,
      (baseline.series.find((row) => row.month === "2084-02")?.value ?? 0) + 3,
    );
    assert.equal(
      result.series.find((row) => row.month === "2084-03")?.value,
      (baseline.series.find((row) => row.month === "2084-03")?.value ?? 0) + 2,
    );
  } finally {
    await db.entryVisit.deleteMany({ where: { candidateId: candidate.id } });
    await db.admissionCandidate.delete({ where: { id: candidate.id } });
  }
});

void it("orders unpublished placements by effective entry before pagination, including the semester-date fallback", async () => {
  const catalog = await seedDashboardCatalog();
  const stage = await db.stage.findUniqueOrThrow({ where: { id: catalog.stageId } });
  const placements: string[] = [];
  const plan = await db.semesterClassPlan.create({
    data: {
      semesterId: catalog.semesterId,
      name: `${TEST_PREFIX}Entry class`,
      scheduleType: "REGULAR",
      format: "IN_PERSON",
      sharedStageId: stage.id,
      slots: [],
      recordedById: ADMIN.id,
    },
  });
  try {
    // Older draft rows with later entry dates must not hide the earlier effective entries.
    for (let index = 0; index < 13; index++) {
      const studentId = await seedStudent({ suffix: `Home late entry ${index}`, createdAt: NOW });
      const row = await db.semesterPlacement.create({
        data: {
          semesterId: catalog.semesterId,
          studentId,
          trackId: stage.trackId,
          stageId: stage.id,
          mode: "ENTRY",
          planId: plan.id,
          effectiveDate: new Date("2084-04-01"),
          recordedById: ADMIN.id,
        },
      });
      placements.push(row.id);
    }
    const tomorrowStudent = await seedStudent({ suffix: "Home tomorrow entry", createdAt: NOW });
    const tomorrow = await db.semesterPlacement.create({
      data: {
        semesterId: catalog.semesterId,
        studentId: tomorrowStudent,
        trackId: stage.trackId,
        mode: "ENTRY",
        planId: plan.id,
        effectiveDate: new Date("2084-03-11"),
        recordedById: ADMIN.id,
      },
    });
    placements.push(tomorrow.id);
    const pastStudent = await seedStudent({ suffix: "Home past entry", createdAt: NOW });
    const past = await db.semesterPlacement.create({
      data: {
        semesterId: catalog.semesterId,
        studentId: pastStudent,
        trackId: stage.trackId,
        mode: "ENTRY",
        planId: plan.id,
        recordedById: ADMIN.id,
      },
    });
    placements.push(past.id);
    const home = await caller(ADMIN, NOW).dashboard.home();
    const preview = home.groups.find((group) => group.kind === "semester");
    assert.equal(preview?.total, 15);
    assert.equal(preview?.items.length, HOME_PREVIEW_SIZE);
    assert.deepEqual(
      preview?.items.slice(0, 2).map((item) => [item.id, item.timing]),
      [
        [past.id, { kind: "entry", date: "2084-02-01" }],
        [tomorrow.id, { kind: "entry", date: "2084-03-11" }],
      ],
    );
    const last = await caller(ADMIN, NOW).dashboard.pending({ kind: "semester", page: 2 });
    assert.equal(last.total, 15);
    assert.deepEqual(
      last.items.map((item) => item.date),
      ["2084-04-01", "2084-04-01", "2084-04-01"],
    );
  } finally {
    await db.semesterPlacement.deleteMany({ where: { id: { in: placements } } });
    await db.semesterClassPlan.delete({ where: { id: plan.id } });
  }
});

void it("keeps placements without a chosen class in their own queue, oldest first", async () => {
  const catalog = await seedDashboardCatalog();
  const stage = await db.stage.findUniqueOrThrow({ where: { id: catalog.stageId } });
  const placements: string[] = [];
  try {
    const before = await caller(ADMIN, NOW).dashboard.home();
    const count = (kind: "semester" | "nextClass"): number =>
      before.groups.find((group) => group.kind === kind)?.total ?? 0;
    for (const [suffix, createdAt] of [
      ["Home next class recent", new Date("2084-03-09T12:00:00Z")],
      ["Home next class oldest", new Date("2084-02-08T12:00:00Z")],
    ] as const) {
      const studentId = await seedStudent({ suffix, createdAt: NOW });
      const row = await db.semesterPlacement.create({
        data: {
          semesterId: catalog.semesterId,
          studentId,
          trackId: stage.trackId,
          stageId: stage.id,
          mode: "ADVANCE",
          recordedById: ADMIN.id,
          createdAt,
        },
      });
      placements.push(row.id);
    }
    const home = await caller(ADMIN, NOW).dashboard.home();
    const group = home.groups.find((item) => item.kind === "nextClass");
    assert.equal(group?.total, count("nextClass") + 2);
    assert.equal(home.groups.find((item) => item.kind === "semester")?.total, count("semester"));
    const [oldest] = group?.items ?? [];
    assert.equal(oldest?.id, placements[1]);
    assert.equal(oldest?.date, "2084-02-08");
    assert.equal(oldest?.detail, `${TEST_PREFIX}2084.1 · ${stage.name}`);
    assert.deepEqual(oldest?.action, {
      kind: "link",
      href: `/turmas/formacao/pessoa/${placements[1]!}?semestre=${catalog.semesterId}`,
    });
    const filtered = await caller(ADMIN, NOW).students.list({
      search: "Home next class",
      pending: ["nextClass"],
    });
    assert.equal(filtered.total, 2);
    assert.deepEqual(
      filtered.rows
        .map((row) => row.pendingFacts?.nextClass?.waitingDays ?? -1)
        .toSorted((first, second) => first - second),
      [1, 31],
    );
  } finally {
    await db.semesterPlacement.deleteMany({ where: { id: { in: placements } } });
  }
});

void it("dates correction and allocation waits from received work rather than the visit or lead creation date", async () => {
  const candidateIds: string[] = [];
  const visits: string[] = [];
  try {
    for (const [suffix, visitDate, uploadedAt, waitingAt] of [
      ["Earlier visit, newer upload", "2084-03-01", "2084-03-10T12:00:00Z", "2084-03-09T12:00:00Z"],
      ["Later visit, oldest upload", "2084-03-05", "2084-03-07T02:30:00Z", "2084-03-08T02:30:00Z"],
    ]) {
      const candidate = await db.admissionCandidate.create({
        data: {
          fullName: `${TEST_PREFIX}${suffix}`,
          email: "home-wait@example.com",
          recordedById: ADMIN.id,
          allocationPendingAt: new Date(waitingAt!),
          allocationPendingReason: "Aguardando horário compatível",
        },
      });
      candidateIds.push(candidate.id);
      const visit = await db.entryVisit.create({
        data: {
          candidateId: candidate.id,
          kind: "PLACEMENT",
          date: new Date(visitDate!),
          startTime: new Date("1970-01-01T10:00:00Z"),
          endTime: new Date("1970-01-01T11:00:00Z"),
          format: "IN_PERSON",
          recordedById: ADMIN.id,
          assessment: {
            create: {
              bucket: "test-private",
              key: `home/${candidate.id}`,
              fileName: "placement.pdf",
              contentType: "application/pdf",
              byteLength: 10,
              uploadedById: ADMIN.id,
              uploadedAt: new Date(uploadedAt!),
            },
          },
        },
      });
      visits.push(visit.id);
    }
    const placement = await caller(ADMIN, NOW).dashboard.pending({ kind: "placement", page: 1 });
    assert.deepEqual(
      placement.items.filter((item) => candidateIds.includes(item.id)).map((item) => item.id),
      [candidateIds[1], candidateIds[0]],
    );
    const oldestCorrection = placement.items.find((item) => item.id === candidateIds[1]);
    assert.equal(oldestCorrection?.date, "2084-03-06");
    assert.deepEqual(oldestCorrection?.timing, {
      kind: "waiting",
      since: "2084-03-07T02:30:00.000Z",
    });
    const allocation = await caller(ADMIN, NOW).dashboard.pending({ kind: "allocation", page: 1 });
    assert.deepEqual(
      allocation.items.filter((item) => candidateIds.includes(item.id)).map((item) => item.id),
      [candidateIds[1], candidateIds[0]],
    );
    const oldestAllocation = allocation.items.find((item) => item.id === candidateIds[1]);
    assert.equal(oldestAllocation?.date, "2084-03-07");
    assert.deepEqual(oldestAllocation?.timing, {
      kind: "waiting",
      since: "2084-03-08T02:30:00.000Z",
    });
  } finally {
    await db.entryVisitAssessment.deleteMany({ where: { visitId: { in: visits } } });
    await db.entryVisit.deleteMany({ where: { id: { in: visits } } });
    await db.admissionCandidate.deleteMany({ where: { id: { in: candidateIds } } });
  }
});

void it("preserves dated, frozen and substitute teachers in the minimal pending lesson read", async () => {
  const catalog = await seedDashboardCatalog();
  const classId = await seedClass({
    code: "Minimal responsibility",
    teacherId: TEACHER.id,
    ...catalog,
  });
  await db.user.update({ where: { id: TEACHER.id }, data: { name: "Original docente" } });
  await db.user.update({ where: { id: OTHER_TEACHER.id }, data: { name: "Sucessora docente" } });
  await db.classTeacherAssignment.create({
    data: { classId, teacherId: OTHER_TEACHER.id, effectiveDate: new Date("2084-03-05") },
  });
  const original = await seedSession({ classId, date: "2084-03-02" });
  const dated = await seedSession({ classId, date: "2084-03-06" });
  const frozen = await seedSession({ classId, date: "2084-03-07" });
  const substituted = await seedSession({ classId, date: "2084-03-08" });
  await db.classSession.update({
    where: { id: frozen },
    data: { usualTeacherId: TEACHER.id, responsibilityFrozenAt: NOW },
  });
  await db.classSubstitution.create({
    data: {
      classId,
      classSessionId: substituted,
      date: new Date("2084-03-08"),
      teacherId: TEACHER.id,
      recordedById: ADMIN.id,
    },
  });
  await db.teacherProfile.create({
    data: { userId: TEACHER.id, departureDate: new Date("2084-03-05") },
  });
  // Historical relation identities must remain readable after soft deletion.
  await db.user.update({ where: { id: TEACHER.id }, data: { deletedAt: NOW } });
  try {
    const pending = await caller(ADMIN, NOW).dashboard.pending({ kind: "lessons", page: 1 });
    const byId = new Map(pending.items.map((row) => [row.id, row.detail]));
    assert.equal(byId.get(original), "14:00 · Original docente");
    assert.equal(byId.get(dated), "14:00 · Sucessora docente");
    assert.equal(byId.get(frozen), "14:00 · Original docente");
    assert.equal(byId.get(substituted), "14:00 · Original docente");
    const meetings = await meetingsBetween({
      database: db,
      from: "2084-03-02",
      through: "2084-03-09",
      now: NOW,
    });
    const bySession = new Map(meetings.map((row) => [row.sessionId, row]));
    assert.equal(bySession.get(original)?.usualTeacherName, "Original docente");
    assert.equal(bySession.get(dated)?.usualTeacherName, "Sucessora docente");
    assert.equal(bySession.get(frozen)?.usualTeacherName, "Original docente");
    // Agenda suppresses substitutes after departure unless responsibility was frozen.
    assert.equal(bySession.get(substituted)?.substituteTeacherId, null);
    assert.equal(bySession.get(substituted)?.usualTeacherName, "Sucessora docente");
    const lessonCaller = caller(ADMIN, new Date("2084-03-12T20:00:00Z"));
    const grouped = await lessonCaller.dashboard.pendingLessons();
    const responsibleByLesson = new Map(
      grouped.flatMap((group) => group.lessons.map((lesson) => [lesson.id, group.teacherName])),
    );
    assert.deepEqual(
      [original, dated, frozen, substituted].map((id) => responsibleByLesson.get(id)),
      ["Original docente", "Sucessora docente", "Original docente", "Original docente"],
    );
  } finally {
    await db.classSubstitution.deleteMany({ where: { classId } });
    await db.user.update({
      where: { id: TEACHER.id },
      data: { deletedAt: null, name: `${TEST_PREFIX}TEACHER` },
    });
    await db.user.update({
      where: { id: OTHER_TEACHER.id },
      data: { name: `${TEST_PREFIX}TEACHER` },
    });
  }
});

void it("serves pending lesson summaries and pages without sending every detail initially", async () => {
  const catalog = await seedDashboardCatalog();
  const classId = await seedClass({ code: "Paged lessons", teacherId: TEACHER.id, ...catalog });
  const ids: string[] = [];
  for (let day = 1; day <= 5; day += 1) {
    ids.push(await seedSession({ classId, date: `2084-03-0${day}` }));
  }
  const lessonCaller = caller(ADMIN, new Date("2084-03-12T20:00:00Z"));
  const full = await lessonCaller.dashboard.pendingLessons();
  const group = full.find((item) => item.lessons.some((lesson) => ids.includes(lesson.id)));
  assert.ok(group);
  const summaries = await lessonCaller.dashboard.pendingLessonSummaries();
  assert.deepEqual(
    summaries.map(({ teacherId, high, low, total }) => ({ teacherId, high, low, total })),
    full.map(({ teacherId, high, low, lessons }) => ({
      teacherId,
      high,
      low,
      total: lessons.length,
    })),
  );
  const first = await lessonCaller.dashboard.pendingLessonPage({
    teacherId: group.teacherId,
    page: 1,
    pageSize: 2,
  });
  const second = await lessonCaller.dashboard.pendingLessonPage({
    teacherId: group.teacherId,
    page: 2,
    pageSize: 2,
  });
  assert.equal(first.total, group.lessons.length);
  assert.deepEqual(first.lessons, group.lessons.slice(0, 2));
  assert.deepEqual(second.lessons, group.lessons.slice(2, 4));
});

void it("day agenda keeps projected slots and materialized exceptions while excluding other weekdays", async () => {
  const catalog = await seedDashboardCatalog();
  const projected = await seedClass({
    code: "Projected Wednesday",
    teacherId: TEACHER.id,
    ...catalog,
  });
  const otherDay = await seedClass({ code: "Only Monday", teacherId: TEACHER.id, ...catalog });
  const exception = await seedClass({
    code: "Stored exception",
    teacherId: TEACHER.id,
    ...catalog,
  });
  for (const [classId, weekday] of [
    [projected, "WEDNESDAY"],
    [otherDay, "MONDAY"],
    [exception, "MONDAY"],
  ] as const) {
    await db.classScheduleSlot.create({
      data: {
        classId,
        weekday,
        startTime: new Date("1970-01-01T14:00:00Z"),
        endTime: new Date("1970-01-01T16:00:00Z"),
      },
    });
  }
  const stored = await seedSession({ classId: exception, date: "2084-03-08" });
  const rows = await meetingsBetween({
    database: db,
    from: "2084-03-08",
    through: "2084-03-08",
    now: NOW,
  });
  const own = rows.filter((row) => [projected, otherDay, exception].includes(row.classId));
  assert.deepEqual(own.map((row) => row.classId).toSorted(), [projected, exception].toSorted());
  assert.equal(own.find((row) => row.classId === projected)?.sessionId, null);
  assert.equal(own.find((row) => row.classId === exception)?.sessionId, stored);
});

const CONTRACT_QUEUES = new Set<string>(["contracts", "renewals", "materials"]);

async function groupsOf(
  role: "COORDINATOR" | "SECRETARY",
): Promise<{ kinds: string[]; canViewFinance: boolean }> {
  const home = await caller({ ...ADMIN, role }, NOW).dashboard.home();
  return { kinds: home.groups.map((group) => group.kind), canViewFinance: home.canViewFinance };
}

void it("leaves the contract queues out for a profile without contracts and keeps the finance flag for full administrators", async () => {
  assert.deepEqual(await groupsOf("COORDINATOR"), {
    kinds: [...HOME_GROUPS],
    canViewFinance: false,
  });
  assert.deepEqual(await groupsOf("SECRETARY"), {
    kinds: HOME_GROUPS.filter((kind) => !CONTRACT_QUEUES.has(kind)),
    canViewFinance: false,
  });
});

void it("uses the named next semester during recess and projects reserved seats only before opening day", async () => {
  const catalog = await seedDashboardCatalog();
  await db.period.create({
    data: {
      name: TEST_PREFIX + "2083.2",
      startDate: new Date("2083-08-01"),
      endDate: new Date("2083-12-18"),
    },
  });
  const classId = await seedClass({ code: "Recess", teacherId: TEACHER.id, ...catalog });
  const studentId = await seedStudent({ suffix: "Recess", createdAt: new Date("2083-12-01") });
  const entryDate = new Date("2084-02-05");
  await db.enrollment.create({
    data: {
      studentId,
      classId,
      entryDate,
      progressRecords: { create: { stageId: catalog.stageId, startDate: entryDate } },
    },
  });
  const exported = await readCatalogExport(
    { db, staffUser: { ...ADMIN, role: "SYSTEM_ADMIN" }, now: new Date("2083-12-19T03:00:00Z") },
    { key: "fila_e_vagas", title: "Fila e vagas", chart: null },
  );
  assert.equal(
    exported.rows.find((item) => item.estagio === TEST_PREFIX + "Stage")?.semestre,
    TEST_PREFIX + "2084.1",
  );
  assert.ok(exported.columns.some((column) => column.name === "semestre"));
  for (const [date, seats] of [
    ["2083-12-19", 11],
    ["2084-01-01", 11],
    ["2084-02-01", 12],
    ["2084-02-05", 11],
  ] as const) {
    const rows = await caller(ADMIN, new Date(date + "T03:00:00Z")).dashboard.placementDemand();
    const row = rows.find((item) => item.stage === TEST_PREFIX + "Stage");
    assert.equal(row?.seats, seats, date);
    assert.equal(row.semesterName, TEST_PREFIX + "2084.1");
  }
});

void it("keeps December receipts in a rolling year at São Paulo midnight on January 1", async () => {
  const payer = await db.payer.create({ data: { name: TEST_PREFIX + "December" } });
  try {
    await db.paymentEntry.create({
      data: { payerId: payer.id, date: new Date("2083-12-19"), amountCents: 54321, method: "PIX" },
    });
    const business = await caller(ADMIN, new Date("2084-01-01T03:00:00Z")).dashboard.business();
    assert.equal(business.months.length, 12);
    assert.equal(business.months[0]?.month, "2083-02");
    assert.equal(business.months.at(-2)?.receivedCents, 54321);
    assert.equal(business.months.at(-1)?.month, "2084-01");
  } finally {
    await db.paymentEntry.deleteMany({ where: { payerId: payer.id } });
    await db.payer.delete({ where: { id: payer.id } });
  }
});
