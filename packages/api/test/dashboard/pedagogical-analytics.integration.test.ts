import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { db } from "@lazuli/db";
import {
  ADMIN,
  TEACHER,
  OTHER_TEACHER,
  TEST_PREFIX,
  caller,
  ensureDashboardUsers,
  cleanDashboardDatabase,
  seedDashboardCatalog,
  seedClass,
  seedStudent,
  seedSession,
} from "../support/dashboard-test-support.js";

const now = new Date("2085-01-08T15:00:00Z");
const dashboard = caller(ADMIN, now).dashboard;
const added = {
  stage: "",
  first: "",
  second: "",
  priorClass: "",
  classA: "",
  classB: "",
  transferred: "",
  newEnrollment: "",
  payer: "",
};
const date = (day: string): Date => new Date(day);
type EnrollmentFixture = {
  stageId?: string;
  classId: string;
  start: string;
  end?: string;
  reason?: "TRANSFERRED" | "DROPPED";
};
async function enroll(
  studentId: string,
  { classId, start, end, reason = "DROPPED", stageId = added.stage }: EnrollmentFixture,
): Promise<{ id: string }> {
  return db.enrollment.create({
    data: {
      classId,
      studentId,
      entryDate: date(start),
      ...(end ? { exitDate: date(end), exitReason: reason } : {}),
      progressRecords: {
        create: {
          stageId,
          startDate: date(start),
          ...(end ? { endDate: date(end), endReason: reason } : {}),
        },
      },
    },
  });
}
async function student(suffix: string): Promise<string> {
  return seedStudent({ suffix, createdAt: date("2083-01-01") });
}
before(async () => {
  await ensureDashboardUsers();
  const catalog = await seedDashboardCatalog();
  added.stage = catalog.stageId;
  added.first = catalog.semesterId;
  const prior = await db.period.create({
    data: {
      name: TEST_PREFIX + "2083.2",
      startDate: date("2083-07-01"),
      endDate: date("2083-12-20"),
    },
  });
  const second = await db.period.create({
    data: {
      name: TEST_PREFIX + "2084.2",
      startDate: date("2084-07-01"),
      endDate: date("2084-12-20"),
    },
  });
  added.second = second.id;
  const earlyClass = await seedClass({
    code: "Early",
    teacherId: TEACHER.id,
    semesterId: added.first,
    stageId: added.stage,
  });
  added.classA = await seedClass({
    code: "A",
    teacherId: TEACHER.id,
    semesterId: added.second,
    stageId: added.stage,
  });
  added.classB = await seedClass({
    code: "B",
    teacherId: OTHER_TEACHER.id,
    semesterId: added.second,
    stageId: added.stage,
  });
  const priorClass = await seedClass({
    code: "Origin",
    teacherId: TEACHER.id,
    semesterId: prior.id,
    stageId: added.stage,
  });
  added.priorClass = priorClass;
  const early = await student("Early withdrawal");
  await enroll(early, {
    classId: priorClass,
    start: "2083-07-01",
    end: "2084-02-01",
    reason: "TRANSFERRED",
  });
  await enroll(early, { classId: earlyClass, start: "2084-02-01", end: "2084-02-02" });
  const late = await student("Late withdrawal");
  await enroll(late, { classId: added.classA, start: "2084-07-01", end: "2084-12-20" });
  added.transferred = await student("Internal transfer");
  await enroll(added.transferred, {
    classId: added.classA,
    start: "2084-07-01",
    end: "2084-09-01",
    reason: "TRANSFERRED",
  });
  const transfer = await enroll(added.transferred, { classId: added.classB, start: "2084-09-01" });
  added.newEnrollment = transfer.id;
  const open = await student("Awaiting decision");
  await enroll(open, { classId: added.classA, start: "2084-07-01" });
  const long = await student("Long contract");
  await enroll(long, { classId: added.classA, start: "2084-07-01" });
  for (const studentId of [late, added.transferred, open, long])
    await enroll(studentId, {
      classId: earlyClass,
      start: "2084-02-01",
      end: "2084-07-01",
      reason: "TRANSFERRED",
    });
  await enroll(await student("Incoming pupil"), { classId: added.classA, start: "2084-07-02" });
  const payer = await db.payer.create({ data: { name: TEST_PREFIX + "Analytics payer" } });
  added.payer = payer.id;
  const contract = async (
    studentId: string,
    { end, renewedFromId }: { end: string; renewedFromId?: string },
  ): Promise<{ id: string }> =>
    db.contract.create({
      data: {
        studentId,
        payerId: added.payer,
        endsOn: date(end),
        ...(renewedFromId ? { renewedFromId, agreedOn: date("2085-01-06") } : {}),
      },
    });
  const due = await contract(added.transferred, { end: "2084-08-10" });
  await contract(added.transferred, { end: "2084-10-10" });
  await contract(added.transferred, { end: "2085-08-10", renewedFromId: due.id });
  await contract(open, { end: "2084-09-30" });
  await contract(long, { end: "2086-06-30" });
  await contract(late, { end: "2085-06-30" });
  const confirmed = await seedSession({
    classId: added.classB,
    date: "2084-09-04",
    attendanceConfirmedAt: date("2084-09-04T20:00:00Z"),
  });
  await db.attendance.create({
    data: {
      classSessionId: confirmed,
      enrollmentId: added.newEnrollment,
      status: "PRESENT",
      recordedById: ADMIN.id,
    },
  });
  await seedSession({ classId: added.classB, date: "2084-09-11" });
  await db.admissionCandidate.create({
    data: {
      fullName: TEST_PREFIX + "Waiting",
      email: "waiting@example.test",
      stageId: added.stage,
      scheduleType: "REGULAR",
      allocationPendingAt: now,
      recordedById: ADMIN.id,
    },
  });
  await db.admissionCandidate.create({
    data: {
      fullName: TEST_PREFIX + "PPT waiting",
      email: "queue@example.test",
      stageId: added.stage,
      scheduleType: "PERSONALIZED",
      allocationPendingAt: now,
      recordedById: ADMIN.id,
    },
  });
  const personal = await db.class.create({
    data: {
      internalCode: TEST_PREFIX + "PPT",
      teacherId: TEACHER.id,
      scheduleType: "PERSONALIZED",
      format: "IN_PERSON",
      semesterId: added.second,
      year: 2084,
      capacity: 1,
      portalClassName: "PPT",
    },
  });
  const incoming = await student("PPT placement");
  const placement = await enroll(incoming, { classId: personal.id, start: "2084-07-15" });
  await db.admissionCandidate.create({
    data: {
      fullName: TEST_PREFIX + "PPT entrant",
      email: "ppt@example.test",
      stageId: added.stage,
      studentId: incoming,
      enrollmentId: placement.id,
      status: "ENROLLED",
      scheduleType: "PERSONALIZED",
      recordedById: ADMIN.id,
    },
  });
});
after(async () => {
  const students = { student: { fullName: { startsWith: TEST_PREFIX } } };
  await db.admissionCandidate.deleteMany({ where: { fullName: { startsWith: TEST_PREFIX } } });
  await db.attendance.deleteMany({ where: { enrollment: students } });
  await db.$transaction(async (tx) => {
    await tx.pedagogicalProgress.deleteMany({ where: { enrollment: students } });
    await tx.enrollment.deleteMany({ where: students });
  });
  if (added.payer) {
    await db.contract.deleteMany({ where: { payerId: added.payer, renewedFromId: { not: null } } });
    await db.contract.deleteMany({ where: { payerId: added.payer } });
    await db.payer.delete({ where: { id: added.payer } });
  }
  await cleanDashboardDatabase();
  await db.guardian.deleteMany({ where: { fullName: TEST_PREFIX + "Comparison guardian" } });
  await db.$disconnect();
});
void it("assigns early and late school exits to the destination semester, regardless of the renewal cutoff", async () => {
  const { rows } = await dashboard.pedagogicalRetention({ group: "school", through: "2084-11-01" });
  const first = rows.find((row) => row.id === added.first)!;
  const second = rows.find((row) => row.id === added.second)!;
  assert.deepEqual([first.previous, first.base, first.exited], [TEST_PREFIX + "2083.2", 1, 1]);
  assert.deepEqual(
    [second.previous, second.base, second.exited, second.entrants],
    [TEST_PREFIX + "2084.1", 4, 1, 2],
  );
  assert.deepEqual([second.both, second.originOnly, second.entrantExits], [4, 0, 0]);
  const { rows: teachers } = await dashboard.pedagogicalRetention({ group: "teacher" });
  const transferred = teachers.find(
    (row) => row.id === added.second && row.groupId === OTHER_TEACHER.id,
  );
  assert.deepEqual([transferred?.base, transferred?.exited, transferred?.transferred], [1, 0, 1]);
});
void it("keeps the original expiry cohort on late renewal and counts each pupil once", async () => {
  const before = await dashboard.pedagogicalRetention({ group: "school", through: "2084-12-20" });
  const after = await dashboard.pedagogicalRetention({ group: "school" });
  const first = before.rows.find((row) => row.id === added.second)!;
  const second = after.rows.find((row) => row.id === added.second)!;
  assert.deepEqual([first.due, first.renewed, second.due, second.renewed], [2, 0, 2, 1]);
});
void it("separates observed zero from missing calls, grades and score", async () => {
  const { groups, weekly } = await dashboard.pedagogicalIndicators({
    periodId: added.second,
    group: "teacher",
  });
  const observed = groups.find((row) => row.id === OTHER_TEACHER.id)!;
  const missing = groups.find((row) => row.id === TEACHER.id)!;
  assert.deepEqual(
    [
      observed.base,
      observed.score.value,
      observed.attendance.value,
      observed.occurrences.value,
      observed.grades.value,
    ],
    [1, 100, 100, 0, null],
  );
  assert.deepEqual([missing.base, missing.score.covered, missing.occurrences.value], [5, 0, null]);
  assert.deepEqual(weekly, [
    { groupId: OTHER_TEACHER.id, week: "2084-09-04", present: 1, marked: 1 },
  ]);
});
void it("keeps the current regular queue independent from historical PPT entries", async () => {
  const { rows, today } = await dashboard.pedagogicalDemand({ periodId: added.first });
  assert.equal(today, "2085-01-08");
  assert.deepEqual(
    rows.find((row) => row.id === added.stage),
    {
      id: added.stage,
      label: TEST_PREFIX + "Stage",
      waiting: 1,
      waitingPpt: 1,
      unspecified: 0,
      ppt: 0,
    },
  );
  const api = caller(ADMIN, now);
  const list = await api.admissions.list({ stageId: added.stage, queue: "ppt" });
  assert.equal(list.total, rows.find((row) => row.id === added.stage)?.waitingPpt);
  const future = await caller(ADMIN, new Date("2084-06-30T03:00:00Z")).dashboard.pedagogicalDemand(
    {},
  );
  const occupied = await db.enrollment.count({
    where: {
      classId: { in: [added.classA, added.classB] },
      OR: [{ exitDate: null }, { exitDate: { gt: new Date("2084-07-01") } }],
    },
  });
  assert.equal(future.next.find((row) => row.id === added.stage)?.seats, 24 - occupied);
  const current = await dashboard.pedagogicalDemand({ periodId: added.second });
  assert.deepEqual(
    current.rows.find((row) => row.id === added.stage),
    {
      id: added.stage,
      label: TEST_PREFIX + "Stage",
      waiting: 1,
      waitingPpt: 1,
      unspecified: 0,
      ppt: 1,
    },
  );
});

void it("retains all twenty pupils from the prior semester and reports five entrants separately", async () => {
  const from = await db.period.create({
    data: {
      name: TEST_PREFIX + "2085.1",
      startDate: date("2085-02-01"),
      endDate: date("2085-06-20"),
    },
  });
  const to = await db.period.create({
    data: {
      name: TEST_PREFIX + "2085.2",
      startDate: date("2085-07-01"),
      endDate: date("2085-12-20"),
    },
  });
  const common = { teacherId: TEACHER.id, stageId: added.stage };
  const source = await seedClass({ ...common, code: "Twenty", semesterId: from.id });
  const destination = await seedClass({ ...common, code: "TwentyFive", semesterId: to.id });
  for (let index = 0; index < 25; index++) {
    const id = await student(`Cohort ${index}`);
    if (index < 20)
      await enroll(id, {
        classId: source,
        start: "2085-02-01",
        end: "2085-06-20",
        reason: "TRANSFERRED",
      });
    await enroll(id, { classId: destination, start: "2085-07-01" });
  }
  const { rows } = await caller(ADMIN, date("2085-12-21")).dashboard.pedagogicalRetention({
    group: "school",
  });
  const result = rows.find((row) => row.id === to.id)!;
  assert.deepEqual(
    [result.base, result.base - result.exited - result.pending, result.entrants],
    [20, 20, 5],
  );
  const unresolved = await student("Awaiting new enrollment");
  await enroll(unresolved, { classId: source, start: "2085-02-01" });
  const next = await caller(ADMIN, date("2085-12-21")).dashboard.pedagogicalRetention({
    group: "school",
  });
  const updated = next.rows.find((row) => row.id === to.id)!;
  assert.deepEqual(
    [updated.base, updated.exited, updated.pending, updated.entrants],
    [21, 0, 1, 5],
  );
  await db.contract.create({
    data: {
      payerId: added.payer,
      studentId: unresolved,
      startsOn: from.startDate,
      endsOn: date("2086-12-20"),
    },
  });
  const withContract = await caller(ADMIN, date("2085-12-21")).dashboard.pedagogicalRetention({
    group: "school",
  });
  const covered = withContract.rows.find((row) => row.id === to.id)!;
  assert.deepEqual(
    [covered.base, covered.exited, covered.pending, covered.due],
    [21, 0, 0, updated.due],
  );
});

void it("intersects age and teachers before counting exits and expiries, including shared pupils once in the school base", async () => {
  const read = caller(ADMIN, date("2087-12-22")).dashboard;
  const { to, source, classA, classB, parallelStage } = await comparisonClasses();
  const shared = await student("Shared adolescent");
  const exited = await student("Adolescent who left");
  const adult = await student("Adult who left");
  const guardian = await db.guardian.create({
    data: { fullName: TEST_PREFIX + "Comparison guardian" },
  });
  for (const id of [shared, exited, adult]) {
    await db.student.update({
      where: { id },
      data: {
        guardianId: guardian.id,
        birthDate: date(id === adult ? "2060-01-01" : "2072-01-01"),
      },
    });
    await enroll(id, {
      classId: source,
      start: "2087-01-10",
      end: "2087-06-20",
      reason: "TRANSFERRED",
    });
  }
  await enroll(shared, { classId: classA, start: "2087-07-01" });
  await enroll(shared, { classId: classB, stageId: parallelStage.id, start: "2087-07-01" });
  await enroll(exited, { classId: classA, start: "2087-07-01", end: "2087-08-01" });
  await enroll(adult, {
    classId: classB,
    stageId: parallelStage.id,
    start: "2087-07-01",
    end: "2087-08-01",
  });
  const due = await db.contract.create({
    data: { studentId: shared, payerId: added.payer, endsOn: date("2087-09-01") },
  });
  await db.contract.create({
    data: {
      studentId: shared,
      payerId: added.payer,
      endsOn: date("2088-09-01"),
      renewedFromId: due.id,
      agreedOn: date("2087-09-15"),
    },
  });
  const filter = {
    periodId: to.id,
    ageBand: "12 a 17 anos",
    teacherIds: [TEACHER.id, OTHER_TEACHER.id],
  } as const;
  const query = (
    group: "age" | "teacher" | "school",
    teacherIds: string[] = [...filter.teacherIds],
  ): ReturnType<typeof read.pedagogicalRetention> =>
    read.pedagogicalRetention({ ...filter, teacherIds, group });
  const teachers = await query("teacher");
  assert.deepEqual(
    teachers.rows
      .map((row) => [row.groupId, row.base, row.exited, row.due, row.renewed])
      .toSorted(),
    [
      [TEACHER.id, 2, 1, 1, 1],
      [OTHER_TEACHER.id, 1, 0, 1, 1],
    ],
  );
  for (const group of ["age", "school"] as const) {
    const { rows } = await query(group);
    assert.deepEqual(
      rows.map((row) => [row.id, row.base, row.exited, row.due, row.renewed]),
      [[to.id, 2, 1, 1, 1]],
    );
  }
  const onlyB = await query("school", [OTHER_TEACHER.id]);
  assert.deepEqual(
    onlyB.rows.map((row) => [row.base, row.exited]),
    [[1, 0]],
  );
});

async function comparisonClasses(): Promise<{
  to: { id: string };
  source: string;
  classA: string;
  classB: string;
  parallelStage: { id: string };
}> {
  const from = await db.period.create({
    data: {
      name: TEST_PREFIX + "2087.1",
      startDate: date("2087-01-10"),
      endDate: date("2087-06-20"),
    },
  });
  const to = await db.period.create({
    data: {
      name: TEST_PREFIX + "2087.2",
      startDate: date("2087-07-01"),
      endDate: date("2087-12-20"),
    },
  });
  const source = await seedClass({
    code: "Comparison origin",
    stageId: added.stage,
    semesterId: from.id,
    teacherId: TEACHER.id,
  });
  const originStage = await db.stage.findUniqueOrThrow({
    where: { id: added.stage },
    include: { track: true },
  });
  const parallelTrack = await db.track.create({
    data: {
      productLineId: originStage.track.productLineId,
      name: TEST_PREFIX + "Parallel track",
      status: "ACTIVE",
    },
  });
  const parallelStage = await db.stage.create({
    data: {
      trackId: parallelTrack.id,
      name: TEST_PREFIX + "Parallel stage",
      internalCode: "CMP2",
      sequence: 1,
    },
  });
  const classA = await seedClass({
    code: "Comparison A",
    stageId: added.stage,
    semesterId: to.id,
    teacherId: TEACHER.id,
  });
  const classB = await seedClass({
    code: "Comparison B",
    stageId: parallelStage.id,
    semesterId: to.id,
    teacherId: OTHER_TEACHER.id,
  });
  return { to, source, classA, classB, parallelStage };
}

void it("counts a withdrawal between semesters in the destination turn only", async () => {
  const before = await dashboard.pedagogicalRetention({ group: "school" });
  const betweenTerms = await student("Withdrawal between terms");
  await enroll(betweenTerms, {
    classId: added.priorClass,
    start: "2083-09-01",
    end: "2083-12-22",
  });

  const after = await dashboard.pedagogicalRetention({ group: "school" });
  const original = before.rows.find(({ id }) => id === added.first)!;
  const turn = after.rows.find(({ id }) => id === added.first)!;
  assert.deepEqual(
    [turn.base, turn.exited, turn.pending],
    [original.base + 1, original.exited + 1, original.pending],
  );
  assert.deepEqual(
    after.rows.filter(({ id }) => id !== added.first),
    before.rows.filter(({ id }) => id !== added.first),
  );
});

void it("uses distinct staff labels in the teacher options and unfiltered comparisons", async () => {
  const options = await dashboard.pedagogicalRetentionTeachers();
  const comparison = await dashboard.pedagogicalRetention({
    periodId: added.second,
    group: "teacher",
  });
  const expected = [
    [TEACHER.id, `${TEST_PREFIX}TEACHER · ${TEACHER.email}`],
    [OTHER_TEACHER.id, `${TEST_PREFIX}TEACHER · ${OTHER_TEACHER.email}`],
  ];
  assert.deepEqual(
    expected.map(([id]) => [id, options.find((option) => option.id === id)?.label]),
    expected,
  );
  assert.deepEqual(
    expected.map(([id]) => [id, comparison.rows.find((row) => row.groupId === id)?.label]),
    expected,
  );
});

void it("counts the leads of the last ninety days by origin, as the list they open", async () => {
  const lead = (suffix: string, createdAt: string): Promise<{ id: string }> =>
    db.admissionCandidate.create({
      data: {
        fullName: `${TEST_PREFIX}${suffix}`,
        recordedById: ADMIN.id,
        source: "INSTAGRAM",
        email: "lead@example.test",
        createdAt: new Date(createdAt),
      },
    });
  const before = await dashboard.leadOrigins();
  const admissions = caller(ADMIN, now).admissions;
  const total = async (): Promise<number> => {
    const list = await admissions.list({ statuses: [], arrivedFrom: before.from });
    return list.total;
  };
  const listed = await total();
  // The window opens at midnight in São Paulo, three hours after midnight UTC.
  const rows = await Promise.all([
    lead("Lead outside", "2084-10-11T02:59:00Z"),
    lead("Lead first day", "2084-10-11T03:00:00Z"),
  ]);
  try {
    const counted = await dashboard.leadOrigins();
    const of = (result: typeof before): number =>
      result.origins.find((row) => row.source === "INSTAGRAM")?.leads ?? 0;
    assert.deepEqual([before.from, before.through], ["2084-10-11", "2085-01-08"]);
    assert.equal(of(counted) - of(before), 1);
    assert.equal((await total()) - listed, 1);
  } finally {
    await db.admissionCandidate.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } });
  }
});

void it("counts direct PPT enrollment at its entry stage separately from the live queue", async () => {
  const personal = await db.class.findFirstOrThrow({
    where: { internalCode: TEST_PREFIX + "PPT" },
  });
  const direct = await student("Direct PPT");
  await enroll(direct, { classId: personal.id, start: "2084-08-01", end: "2084-10-01" });
  const period = { periodId: added.second };
  const before = await caller(
    ADMIN,
    new Date("2084-08-01T02:59:59.999Z"),
  ).dashboard.pedagogicalDemand(period);
  const entry = await caller(ADMIN, new Date("2084-08-01T03:00:00Z")).dashboard.pedagogicalDemand(
    period,
  );
  const recess = await caller(ADMIN, new Date("2085-01-08T03:00:00Z")).dashboard.pedagogicalDemand(
    period,
  );
  assert.deepEqual(
    [before, entry, recess].map((result) => {
      const row = result.rows.find((item) => item.id === added.stage);
      return [row?.ppt, row?.waitingPpt];
    }),
    [
      [1, 1],
      [2, 1],
      [2, 1],
    ],
  );
});
