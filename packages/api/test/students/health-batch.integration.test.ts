import assert from "node:assert/strict";
import { it } from "node:test";
import { db, readStudentHealthBatch } from "@lazuli/db";
import { createCaller } from "@lazuli/api";
import {
  ADMIN,
  NOW,
  PREFIX,
  CLASS_A_CODE,
  CLASS_B_CODE,
  caller,
  cleanStudentsListFixture,
  seedStudentsListFixture,
  fullNameOf,
} from "../support/students-list-test-support.js";

void it("loads 25 scores with four bulk reads while preserving profile scores and missing data", async (test) => {
  await cleanStudentsListFixture();
  try {
    await seedStudentsListFixture();
    const classroom = await db.class.findFirstOrThrow({ where: { internalCode: CLASS_A_CODE } });
    const original = await db.student.findMany({
      where: {
        fullName: {
          in: [fullNameOf("Ana Attend"), fullNameOf("Bruno Low"), fullNameOf("Carla NoData")],
        },
      },
      orderBy: { fullName: "asc" },
    });
    const stage = await db.stage.findFirstOrThrow({ where: { name: `${PREFIX}Stage` } });
    const ids = original.map((student) => student.id);
    for (let index = 0; index < 22; index++) {
      const student = await db.student.create({
        data: {
          fullName: `${PREFIX}Batch ${index}`,
          enrollments: {
            create: {
              classId: classroom.id,
              entryDate: new Date("2044-02-01"),
              progressRecords: { create: { stageId: stage.id, startDate: new Date("2044-02-01") } },
            },
          },
        },
      });
      ids.push(student.id);
    }
    const sqlRead = test.mock.fn();
    const counted = {
      $kysely: db.$kysely.withPlugin({
        transformQuery(args) {
          sqlRead();
          return args.node;
        },
        transformResult(args) {
          return Promise.resolve(args.result);
        },
      }),
      student: { ...db.student, findMany: test.mock.fn(db.student.findMany.bind(db.student)) },
      enrollment: {
        ...db.enrollment,
        findMany: test.mock.fn(db.enrollment.findMany.bind(db.enrollment)),
      },
      pedagogicalOccurrence: {
        ...db.pedagogicalOccurrence,
        findMany: test.mock.fn(db.pedagogicalOccurrence.findMany.bind(db.pedagogicalOccurrence)),
      },
    };
    const readers = [
      counted.student.findMany,
      counted.enrollment.findMany,
      sqlRead,
      counted.pedagogicalOccurrence.findMany,
    ];
    const results = await readStudentHealthBatch({ database: counted, ids, now: NOW });
    assert.equal(results.length, 25);
    assert.equal(
      readers.reduce((sum, reader) => sum + reader.mock.callCount(), 0),
      4,
      "student, enrollment, session and occurrence reads must not grow per row",
    );
    const [ana, bruno, carla] = original;
    assert.ok(ana);
    assert.ok(bruno);
    assert.ok(carla);
    // Attendance 75/25, no grades, no occurrences: (attendance * 35 + 100 * 20) / 55.
    assert.equal(results.find((row) => row.studentId === ana.id)?.score, 84);
    assert.equal(results.find((row) => row.studentId === bruno.id)?.score, 52);
    assert.equal(results.find((row) => row.studentId === carla.id)?.score, null);
    for (const student of original) {
      const { studentId, ...batch } = results.find((row) => row.studentId === student.id)!;
      assert.equal(studentId, student.id);
      assert.deepEqual(batch, await caller().students.health({ id: student.id }));
    }
    for (const reader of readers) reader.mock.resetCalls();
    await readStudentHealthBatch({ database: counted, ids: [ana.id], now: NOW });
    assert.equal(
      readers.reduce((sum, reader) => sum + reader.mock.callCount(), 0),
      4,
      "one and 25 students use the same number of read operations",
    );
    await db.student.update({ where: { id: ana.id }, data: { deletedAt: NOW } });
    const filtered = await caller().students.healthBatch({ ids: [ana.id, bruno.id, bruno.id] });
    assert.deepEqual(
      filtered.map((row) => row.studentId),
      [bruno.id],
    );
    assert.deepEqual(await caller().students.healthBatch({ ids: [] }), []);
  } finally {
    await cleanStudentsListFixture();
  }
});

void it("counts occurrences only in each student's own class and enrollment windows", async () => {
  await cleanStudentsListFixture();
  try {
    await seedStudentsListFixture();
    const classA = await db.class.findFirstOrThrow({ where: { internalCode: CLASS_A_CODE } });
    const classB = await db.class.findFirstOrThrow({ where: { internalCode: CLASS_B_CODE } });
    const moving = await db.student.findFirstOrThrow({
      where: { fullName: fullNameOf("Davi NoClass") },
    });
    const peer = await db.student.findFirstOrThrow({
      where: { fullName: fullNameOf("Ana Attend") },
    });
    const date = (day: string): Date => new Date(`2044-03-${day}`);
    await db.enrollment.createMany({
      data: [
        { classId: classA.id, entryDate: date("01"), exitDate: date("09") },
        { classId: classB.id, entryDate: date("09"), exitDate: date("16") },
        { classId: classA.id, entryDate: date("23"), exitDate: date("24") },
      ].map((row) => ({ ...row, studentId: moving.id, exitReason: "TRANSFERRED" as const })),
    });
    const inA = await db.classSession.findMany({
      where: { classId: classA.id },
      select: { id: true, date: true, startTime: true, endTime: true },
    });
    const inB = await Promise.all(
      inA.map(({ date, startTime, endTime }) =>
        db.classSession.create({ data: { classId: classB.id, date, startTime, endTime } }),
      ),
    );
    // Both students have occurrences in both classes on all four session dates.
    const ids = [moving.id, peer.id];
    await db.pedagogicalOccurrence.createMany({
      data: ids.flatMap((studentId) =>
        [...inA, ...inB].map((session) => ({
          studentId,
          classSessionId: session.id,
          category: "BEHAVIOR" as const,
          title: "Enrollment window",
          account: "Relato",
          recordedById: ADMIN.id,
        })),
      ),
    });

    const results = await readStudentHealthBatch({ database: db, ids, now: NOW });
    const countFor = (id: string): number | undefined =>
      results.find((row) => row.studentId === id)?.occurrenceCount;
    assert.equal(countFor(moving.id), 3, "A on 02 and 23; B on 09");
    assert.equal(countFor(peer.id), 4, "peer remains enrolled exclusively in A");
    for (const student of results) {
      const { studentId, ...batch } = student;
      assert.deepEqual(batch, await caller().students.health({ id: studentId }));
    }
  } finally {
    await db.pedagogicalOccurrence.deleteMany({
      where: { student: { fullName: { startsWith: PREFIX } } },
    });
    await cleanStudentsListFixture();
  }
});

void it("restricts bulk scores to administration and bounds page size", async () => {
  const anonymous = createCaller({ db, staffUser: null, now: NOW });
  const teacher = createCaller({ db, staffUser: { ...ADMIN, role: "TEACHER" }, now: NOW });
  await assert.rejects(anonymous.students.healthBatch({ ids: [] }), { code: "UNAUTHORIZED" });
  await assert.rejects(teacher.students.healthBatch({ ids: [] }), { code: "FORBIDDEN" });
  await assert.rejects(
    caller().students.healthBatch({ ids: Array.from({ length: 51 }, () => ADMIN.id) }),
    { code: "BAD_REQUEST" },
  );
});
