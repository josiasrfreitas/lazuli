import assert from "node:assert/strict";
import { after, beforeEach, it } from "node:test";
import { createCaller, type StaffUser } from "@lazuli/api";
import { db } from "@lazuli/db";
import {
  cleanEnrollmentFixtures,
  ensureTeacherFor,
  createStudentFor,
  seedTwoStageCatalogFor,
  createPersonalizedClassFor,
  ENROLLMENT_ADMIN_ID,
} from "../support/enrollment/fixtures.js";

const config = {
  prefix: "TeacherLog312 ",
  catalogKey: "teacherlog312",
  catalogKeyPrefix: "teacherlog312",
  teacherId: "00000000-0000-0000-0000-000000003120",
  teacherEmail: "teacherlog312@example.com",
  teacherName: "Teacher 312",
  semesterName: "TeacherLog312 2075.1",
  semesterStart: "2075-02-01",
  semesterEnd: "2075-06-30",
};
const now = new Date("2075-03-20T21:00:00Z");
const admin: StaffUser = {
  id: ENROLLMENT_ADMIN_ID,
  name: "Coordenação",
  email: "admin@example.com",
  role: "ADMIN",
  isEnabled: true,
};
const teacher: StaffUser = {
  ...admin,
  id: config.teacherId,
  role: "TEACHER",
  name: config.teacherName,
  email: config.teacherEmail,
};
const caller = (staffUser = teacher): ReturnType<typeof createCaller> =>
  createCaller({ db, staffUser, now });

async function clean(): Promise<void> {
  const where = { student: { fullName: { startsWith: config.prefix } } };
  await db.pedagogicalOccurrence.deleteMany({ where });
  await db.activityEvent.deleteMany({ where: { subjectName: { startsWith: config.prefix } } });
  await db.teacherProfile.deleteMany({ where: { userId: config.teacherId } });
  await cleanEnrollmentFixtures(config);
}
beforeEach(clean);
after(async () => {
  await clean();
  await db.$disconnect();
});

async function fixture(): Promise<{
  ana: { id: string };
  bruno: { id: string };
  outsider: { id: string };
  early: { id: string };
  late: { id: string };
  classId: string;
}> {
  await ensureTeacherFor(config);
  await db.teacherProfile.create({ data: { userId: config.teacherId } });
  const catalog = await seedTwoStageCatalogFor(config);
  const group = await createPersonalizedClassFor(config, {
    code: "A",
    semesterId: catalog.semesterId,
  });
  const [ana, bruno, outsider] = await Promise.all([
    createStudentFor(config, { suffix: "Ana" }),
    createStudentFor(config, { suffix: "Bruno" }),
    createStudentFor(config, { suffix: "Fora" }),
  ]);
  for (const student of [ana, bruno])
    await db.enrollment.create({
      data: {
        studentId: student.id,
        classId: group.id,
        entryDate: new Date("2075-02-01"),
        progressRecords: {
          create: { stageId: catalog.firstStageId, startDate: new Date("2075-02-01") },
        },
      },
    });
  const session = (date: string): Promise<{ id: string }> =>
    db.classSession.create({
      data: {
        classId: group.id,
        date: new Date(date),
        startTime: new Date("1970-01-01T18:00:00Z"),
        endTime: new Date("1970-01-01T19:00:00Z"),
      },
    });
  const [early, late] = [await session("2075-03-03"), await session("2075-03-17")];
  return { ana, bruno, outsider, early, late, classId: group.id };
}

const values = {
  category: "BEHAVIOR" as const,
  title: "Conversa paralela durante a escuta",
  account: "Os dois conversaram durante o áudio e perderam a instrução.",
  initialResponse: "",
};

void it("records one occurrence per selected student for the same lesson episode", async () => {
  const data = await fixture();
  const result = await caller().occurrences.createForStudents({
    ...values,
    classSessionId: data.late.id,
    studentIds: [data.ana.id, data.bruno.id],
  });
  assert.equal(result.ids.length, 2);
  const rows = await db.pedagogicalOccurrence.findMany({
    where: { id: { in: result.ids } },
    select: { studentId: true, classSessionId: true, recordedById: true, category: true },
  });
  assert.deepEqual(
    rows.map((row) => row.studentId).toSorted(),
    [data.ana.id, data.bruno.id].toSorted(),
  );
  for (const row of rows) {
    assert.equal(row.classSessionId, data.late.id);
    assert.equal(row.recordedById, config.teacherId);
    assert.equal(row.category, "BEHAVIOR");
  }
});

void it("records nothing when one selected student was not in the lesson", async () => {
  const data = await fixture();
  await assert.rejects(
    caller().occurrences.createForStudents({
      ...values,
      classSessionId: data.late.id,
      studentIds: [data.ana.id, data.outsider.id],
    }),
    { code: "BAD_REQUEST" },
  );
  assert.equal(
    await db.pedagogicalOccurrence.count({
      where: { student: { fullName: { startsWith: config.prefix } } },
    }),
    0,
  );
});

void it("orders the log by when things happened and filters by context, status and period", async () => {
  const data = await fixture();
  const record = (input: {
    studentId: string;
    title: string;
    category: "BEHAVIOR" | "HOMEWORK";
    classSessionId?: string;
    occurredOn?: string;
  }): Promise<{ id: string }> =>
    caller().occurrences.create({
      ...values,
      ...input,
      ...(input.occurredOn ? { occurredTime: "10:00" } : {}),
    });
  // Recorded in this order, but they happened in a different one.
  const late = await record({
    studentId: data.ana.id,
    title: "Aula recente",
    category: "BEHAVIOR",
    classSessionId: data.late.id,
  });
  const early = await record({
    studentId: data.bruno.id,
    title: "Aula antiga",
    category: "HOMEWORK",
    classSessionId: data.early.id,
  });
  const outside = await record({
    studentId: data.ana.id,
    title: "Fora de aula",
    category: "HOMEWORK",
    occurredOn: "2075-03-10",
  });

  // The coordination's own record stays outside the teacher's log.
  await caller(admin).occurrences.create({
    ...values,
    studentId: data.ana.id,
    classSessionId: data.late.id,
    title: "Registro da coordenação",
  });

  const all = await caller().occurrences.list({ search: "", page: 1 });
  assert.deepEqual(
    all.rows.map((row) => row.id),
    [late.id, outside.id, early.id],
  );

  const inClass = await caller().occurrences.list({ search: "", page: 1, classId: data.classId });
  assert.deepEqual(
    inClass.rows.map((row) => row.id),
    [late.id, early.id],
  );

  const homework = await caller().occurrences.list({ search: "", page: 1, category: "HOMEWORK" });
  assert.deepEqual(
    homework.rows.map((row) => row.id),
    [outside.id, early.id],
  );

  const recent = await caller().occurrences.list({ search: "", page: 1, from: "2075-03-08" });
  assert.deepEqual(
    recent.rows.map((row) => row.id),
    [late.id, outside.id],
  );

  const closed = await caller().occurrences.list({ search: "", page: 1, status: "CLOSED" });
  assert.equal(closed.total, 0);
});
