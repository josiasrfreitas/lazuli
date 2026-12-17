import { meetingsBetween } from "../../src/teachers/schedule.js";
import assert from "node:assert/strict";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { db } from "@lazuli/db";
import {
  ADMIN,
  OTHER_TEACHER,
  TEACHER,
  TEST_PREFIX,
  caller,
  cleanDashboardDatabase,
  ensureDashboardUsers,
  seedClass,
  seedDashboardCatalog,
  seedSession,
  seedStudent,
} from "../support/dashboard-test-support.js";

// Sunday, 14:00 in São Paulo.
const NOW = new Date("2084-04-30T17:00:00Z");
const CONFIRMED = new Date("2084-04-25T20:00:00Z");
const TWO_HOURS = 120;

const addSlot = (classId: string): Promise<{ id: string }> =>
  db.classScheduleSlot.create({
    data: {
      classId,
      weekday: "TUESDAY",
      startTime: new Date("1970-01-01T14:00:00Z"),
      endTime: new Date("1970-01-01T16:00:00Z"),
    },
    select: { id: true },
  });

void describe("teacher page reads", () => {
  let catalog = { stageId: "", semesterId: "" };
  beforeEach(async () => {
    await clean();
    await ensureDashboardUsers();
    catalog = await seedDashboardCatalog();
  });
  afterEach(clean);
  after(() => db.$disconnect());

  void it("dates each unconfirmed lesson and leaves future and cancelled ones out", async () => {
    const group = await seedClass({ code: "Calls", teacherId: TEACHER.id, ...catalog });
    const open = await seedSession({ classId: group, date: "2084-04-27" });
    const held = await seedSession({
      classId: group,
      date: "2084-04-25",
      attendanceConfirmedAt: CONFIRMED,
    });
    await seedSession({ classId: group, date: "2084-05-02" });
    await seedSession({ classId: group, date: "2084-04-26", status: "CANCELLED" });

    const metrics = await caller(ADMIN, NOW).teachers.metrics({ id: TEACHER.id });

    const row = metrics.classes.find((item) => item.id === group);
    assert.deepEqual(
      row?.lessons.map(({ sessionId, date, confirmed }) => [sessionId, date, confirmed]),
      [
        [held, "2084-04-25", true],
        [open, "2084-04-27", false],
      ],
    );
    assert.deepEqual(metrics.attention.calls, [
      { classId: group, lessons: [{ sessionId: open, date: "2084-04-27" }] },
    ]);
  });

  void it("reports the missing grade and the class average of each phase", async () => {
    const group = await seedClass({ code: "Grades", teacherId: TEACHER.id, ...catalog });
    const graded = await seedStudent({ suffix: "Com nota", createdAt: NOW });
    const behind = await seedStudent({ suffix: "Sem nota", createdAt: NOW });
    for (const studentId of [graded, behind])
      await db.enrollment.create({
        data: {
          studentId,
          classId: group,
          entryDate: new Date("2084-02-01"),
          progressRecords: {
            create: { stageId: catalog.stageId, startDate: new Date("2084-02-01") },
          },
        },
      });
    const progress = await db.pedagogicalProgress.findFirstOrThrow({
      where: { enrollment: { studentId: graded } },
      select: { id: true },
    });
    await db.stageAssessment.create({
      data: {
        studentId: graded,
        stageId: catalog.stageId,
        startedOn: new Date("2084-02-01"),
        createdById: TEACHER.id,
        progressRecords: { connect: { id: progress.id } },
        grades: {
          create: {
            phase: "BLOCK_ONE",
            competence: "ORAL",
            score: 70,
            assessedOn: new Date("2084-03-10"),
            recordedById: TEACHER.id,
          },
        },
      },
    });

    const metrics = await caller(ADMIN, NOW).teachers.metrics({ id: TEACHER.id });

    assert.deepEqual(metrics.attention.missingGrades, [
      {
        classId: group,
        stageId: catalog.stageId,
        stageName: `${TEST_PREFIX}Stage`,
        phase: "BLOCK_ONE",
        studentIds: [behind],
      },
    ]);
    assert.deepEqual(metrics.classes.find((item) => item.id === group)?.phases, [
      { phase: "BLOCK_ONE", average: 70, assessed: 1 },
      { phase: "BLOCK_TWO", average: null, assessed: 0 },
      { phase: "RECOVERY", average: null, assessed: 0 },
    ]);
  });

  void it("counts presence as the class page does, and the lessons left in the semester", async () => {
    const group = await seedClass({ code: "Presence", teacherId: TEACHER.id, ...catalog });
    await addSlot(group);
    const lessons = await Promise.all(
      ["2084-04-11", "2084-04-18", "2084-04-25"].map((date) =>
        seedSession({ classId: group, date, attendanceConfirmedAt: CONFIRMED }),
      ),
    );
    // One absence in three lessons, and an enrollment that only saw the last one.
    const enrollments = [
      { suffix: "Antigo", entryDate: "2084-02-01", absences: [0] },
      { suffix: "Recente", entryDate: "2084-04-20", absences: [2] },
    ];
    for (const { suffix, entryDate, absences } of enrollments) {
      const studentId = await seedStudent({ suffix, createdAt: NOW });
      const { id } = await db.enrollment.create({
        data: {
          studentId,
          classId: group,
          entryDate: new Date(entryDate),
          progressRecords: {
            create: { stageId: catalog.stageId, startDate: new Date(entryDate) },
          },
        },
        select: { id: true },
      });
      await db.attendance.createMany({
        data: lessons.map((classSessionId, index) => ({
          classSessionId,
          enrollmentId: id,
          status: absences.includes(index) ? ("ABSENT" as const) : ("PRESENT" as const),
        })),
      });
    }
    const admin = caller(ADMIN, NOW);

    const metrics = await admin.teachers.metrics({ id: TEACHER.id });
    const page = await admin.classes.rosterAverages({ id: group });

    const row = metrics.classes.find((item) => item.id === group);
    // (2/3 + 0) / 2, each student weighing the same.
    assert.equal(row?.presence.average?.toFixed(2), "33.33");
    assert.equal(page.attendance.average?.toFixed(4), "0.3333");
    assert.equal(row?.score, page.score.average);
    assert.deepEqual(
      row?.lessons.map(({ marked, absent }) => [marked, absent]),
      [
        [2, 1],
        [2, 0],
        [2, 1],
      ],
    );
    // The semester ends on Friday, 2084-06-30: nine Tuesdays left from May 2.
    assert.deepEqual(row?.calendar, { elapsed: 3, total: 12, endsOn: "2084-06-27" });
  });

  void it("projects the next lessons, moving a covered one to who will teach it", async () => {
    const own = await seedClass({ code: "Own", teacherId: TEACHER.id, ...catalog });
    const covered = await seedClass({ code: "Covered", teacherId: OTHER_TEACHER.id, ...catalog });
    await addSlot(own);
    const slot = await addSlot(covered);
    await db.classSubstitution.create({
      data: {
        classId: covered,
        scheduleSlotId: slot.id,
        date: new Date("2084-05-02"),
        teacherId: TEACHER.id,
        recordedById: ADMIN.id,
      },
    });
    const admin = caller(ADMIN, NOW).teachers;

    const mine = await admin.nextLessons({ id: TEACHER.id });
    const other = await admin.nextLessons({ id: OTHER_TEACHER.id });

    assert.equal(mine.today, "2084-04-30");
    assert.deepEqual(
      mine.byClass
        .map((row) => [row.classId, row.date, row.startTime, row.substituting])
        .toSorted((left, right) => String(left[3]).localeCompare(String(right[3]))),
      [
        [own, "2084-05-02", "14:00", false],
        [covered, "2084-05-02", "14:00", true],
      ],
    );
    assert.equal(mine.upcoming.length, 4);
    assert.deepEqual(
      other.byClass.map((row) => [row.classId, row.date, row.substituting]),
      [[covered, "2084-05-09", false]],
    );
  });

  void it("keeps the lesson in progress as next and drops it when it ends", async () => {
    const group = await seedClass({ code: "Today", teacherId: TEACHER.id, ...catalog });
    await addSlot(group);
    const first = async (now: string): Promise<string | undefined> => {
      const lessons = await caller(ADMIN, new Date(now)).teachers.nextLessons({ id: TEACHER.id });
      return lessons.upcoming[0]?.date;
    };
    const editable = async (instant: string): Promise<boolean> => {
      const meetings = await meetingsBetween({
        database: db,
        classIds: [group],
        from: "2084-05-02",
        through: "2084-05-02",
        now: new Date(instant),
      });
      assert.equal(meetings.length, 1);
      return meetings[0]!.editable;
    };
    assert.equal(await editable("2084-05-02T16:59:59Z"), true);
    assert.equal(await editable("2084-05-02T17:00:00Z"), false);
    assert.equal(await editable("2084-05-02T18:59:00Z"), false);
    const midnight = await caller(ADMIN, new Date("2084-05-03T00:00:00Z")).teachers.nextLessons({
      id: TEACHER.id,
    });
    assert.equal(midnight.today, "2084-05-02");
    assert.equal(midnight.upcoming[0]?.date, "2084-05-09");
    // 15:59 and 16:00 in São Paulo, on a lesson from 14:00 to 16:00.
    assert.equal(await first("2084-05-02T18:59:00Z"), "2084-05-02");
    assert.equal(await first("2084-05-02T19:00:00Z"), "2084-05-09");
  });

  void it("answers empty, not an error, for a teacher without classes", async () => {
    const admin = caller(ADMIN, NOW).teachers;
    assert.deepEqual(await admin.nextLessons({ id: TEACHER.id }), {
      today: "2084-04-30",
      upcoming: [],
      byClass: [],
    });
    assert.deepEqual(await admin.monthlyHours({ id: TEACHER.id }), {
      plannedMinutes: 0,
      completedMinutes: 0,
    });
    const metrics = await admin.metrics({ id: TEACHER.id });
    assert.deepEqual(metrics.attention, {
      calls: [],
      students: [],
      occurrenceIds: [],
      missingGrades: [],
    });
  });

  void it("plans the whole month of the teacher's classes", async () => {
    const group = await seedClass({ code: "Hours", teacherId: TEACHER.id, ...catalog });
    await addSlot(group);
    // April 2084 has four Tuesdays: 4, 11, 18 and 25.
    assert.deepEqual(await caller(ADMIN, NOW).teachers.monthlyHours({ id: TEACHER.id }), {
      plannedMinutes: 4 * TWO_HOURS,
      completedMinutes: 0,
    });
  });
});

async function clean(): Promise<void> {
  const classes = { class: { internalCode: { startsWith: TEST_PREFIX } } };
  const students = { student: { fullName: { startsWith: TEST_PREFIX } } };
  await db.$transaction(async (tx) => {
    await tx.attendance.deleteMany({ where: { enrollment: classes } });
    await tx.pedagogicalProgress.deleteMany({ where: { enrollment: classes } });
    await tx.assessmentGrade.deleteMany({ where: { assessment: students } });
    await tx.stageAssessment.deleteMany({ where: students });
    await tx.enrollment.deleteMany({ where: classes });
    await tx.classSubstitution.deleteMany({ where: classes });
    await tx.classScheduleSlot.deleteMany({ where: classes });
  });
  await cleanDashboardDatabase();
}
