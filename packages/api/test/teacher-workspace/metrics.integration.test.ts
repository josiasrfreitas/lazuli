import assert from "node:assert/strict";
import { it } from "node:test";
import { db } from "@lazuli/db";
import {
  ADMIN,
  TEACHER,
  caller,
  cleanDashboardDatabase,
  ensureDashboardUsers,
  seedDashboardCatalog,
  seedClass,
  seedSession,
  seedStudent,
  TEST_PREFIX,
} from "../support/dashboard-test-support.js";

void it("shows the teacher only the occurrences the follow-up rule lets them open", async () => {
  const now = new Date("2084-04-30T17:00:00Z");
  await ensureDashboardUsers();
  try {
    const catalog = await seedDashboardCatalog();
    const group = await seedClass({ code: "Metrics", teacherId: TEACHER.id, ...catalog });
    const student = await seedStudent({ suffix: "Metrics", createdAt: now });
    await db.enrollment.create({
      data: {
        studentId: student,
        classId: group,
        entryDate: new Date("2084-02-01"),
        progressRecords: {
          create: { stageId: catalog.stageId, startDate: new Date("2084-02-01") },
        },
      },
    });
    const session = await seedSession({ classId: group, date: "2084-04-26" });
    const occurrence = (title: string, recordedById: string): Promise<{ id: string }> =>
      db.pedagogicalOccurrence.create({
        data: {
          studentId: student,
          classSessionId: session,
          category: "BEHAVIOR",
          title: `${TEST_PREFIX}${title}`,
          account: "Relato",
          recordedById,
        },
        select: { id: true },
      });
    const own = await occurrence("Própria", TEACHER.id);
    const hidden = await occurrence("Da coordenação", ADMIN.id);
    const shared = await occurrence("Em intervenção", ADMIN.id);
    await db.pedagogicalIntervention.create({
      data: {
        studentId: student,
        responsibleId: TEACHER.id,
        recordedById: ADMIN.id,
        title: `${TEST_PREFIX}Intervenção`,
        treatment: "Plano",
        performedOn: new Date("2084-04-27"),
        occurrences: { create: { occurrenceId: shared.id } },
      },
    });

    const mine = await caller(TEACHER, now).teacherWorkspace.metrics();
    assert.equal("score" in mine, false);
    assert.deepEqual(
      mine.occurrences.map((row) => row.id).toSorted(),
      [own.id, shared.id].toSorted(),
    );
    assert.equal(mine.students.find((row) => row.id === student)?.occurrences, 2);
    assert.deepEqual(
      mine.classes.map((row) => row.id),
      [group],
    );

    const coordination = await caller(ADMIN, now).teachers.metrics({ id: TEACHER.id });
    assert.deepEqual(
      coordination.occurrences.map((row) => row.id).toSorted(),
      [own.id, hidden.id, shared.id].toSorted(),
    );
    assert.equal(coordination.students.find((row) => row.id === student)?.occurrences, 3);

    // Health (score and "Em atenção" level) must ignore occurrences the teacher cannot open.
    const teacherRow = mine.students.find((row) => row.id === student);
    const adminRow = coordination.students.find((row) => row.id === student);
    assert.notEqual(teacherRow?.score, adminRow?.score);
    await db.pedagogicalOccurrence.delete({ where: { id: hidden.id } });
    const withoutHidden = await caller(TEACHER, now).teacherWorkspace.metrics();
    assert.deepEqual(
      teacherRow,
      withoutHidden.students.find((row) => row.id === student),
    );

    await assert.rejects(caller(ADMIN, now).teacherWorkspace.metrics(), { code: "FORBIDDEN" });
  } finally {
    const students = { student: { fullName: { startsWith: TEST_PREFIX } } };
    await db.interventionOccurrence.deleteMany({ where: { intervention: students } });
    await db.pedagogicalIntervention.deleteMany({ where: students });
    await db.pedagogicalOccurrence.deleteMany({ where: students });
    const classes = { class: { internalCode: { startsWith: TEST_PREFIX } } };
    await db.$transaction(async (tx) => {
      await tx.pedagogicalProgress.deleteMany({ where: { enrollment: classes } });
      await tx.enrollment.deleteMany({ where: classes });
    });
    await cleanDashboardDatabase();
    await db.$disconnect();
  }
});
