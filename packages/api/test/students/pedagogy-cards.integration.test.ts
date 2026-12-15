import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { db } from "@lazuli/db";
import {
  ADMIN,
  CLASS_A_CODE,
  PREFIX,
  caller,
  cleanStudentsListFixture,
  fullNameOf,
  seedStudentsListFixture,
} from "../support/students-list-test-support.js";

const START = new Date("2044-02-01");

async function clean(): Promise<void> {
  const student = { fullName: { startsWith: PREFIX } };
  await db.pedagogicalProgress.updateMany({
    where: { enrollment: { student } },
    data: { assessmentId: null },
  });
  await db.assessmentGrade.deleteMany({ where: { assessment: { student } } });
  await db.stageAssessment.deleteMany({ where: { student } });
  await cleanStudentsListFixture();
}
beforeEach(async () => {
  await clean();
  await seedStudentsListFixture();
});
afterEach(clean);

async function idOf(suffix: string): Promise<string> {
  const student = await db.student.findFirstOrThrow({ where: { fullName: fullNameOf(suffix) } });
  return student.id;
}
async function cardsOf(
  suffix: string,
): ReturnType<ReturnType<typeof caller>["students"]["pedagogyCards"]> {
  return caller().students.pedagogyCards({ id: await idOf(suffix) });
}

/** Grades the first block of Oral in the student's open stage. */
async function grade(studentId: string, score: number): Promise<void> {
  const progress = await db.pedagogicalProgress.findFirstOrThrow({
    where: { enrollment: { studentId }, deletedAt: null },
  });
  const assessment = await db.stageAssessment.create({
    data: {
      studentId,
      stageId: progress.stageId,
      startedOn: START,
      createdById: ADMIN.id,
      grades: {
        create: {
          phase: "BLOCK_ONE",
          competence: "ORAL",
          score,
          assessedOn: new Date("2044-03-16"),
          recordedById: ADMIN.id,
        },
      },
    },
  });
  await db.pedagogicalProgress.update({
    where: { id: progress.id },
    data: { assessmentId: assessment.id },
  });
}

async function joinClass(suffix: string): Promise<string> {
  const studentId = await idOf(suffix);
  const group = await db.class.findFirstOrThrow({ where: { internalCode: CLASS_A_CODE } });
  await db.enrollment.create({
    data: {
      studentId,
      classId: group.id,
      entryDate: START,
      progressRecords: { create: { stageId: group.sharedStageId!, startDate: START } },
    },
  });
  return studentId;
}

void it("lists the confirmed lessons of the stage in order, with the same rate as the record", async () => {
  const { today, stages } = await cardsOf("Ana Attend");
  assert.equal(today, "2044-04-15");
  assert.equal(stages.length, 1);
  const { attendance, stage, from } = stages[0]!;
  assert.equal(stage, `${PREFIX}Stage`);
  assert.equal(from, "2044-02-01");
  assert.deepEqual(
    attendance.lessons.map(({ date, state }) => [date, state]),
    [
      ["2044-03-02", "PRESENT"],
      ["2044-03-09", "PRESENT"],
      ["2044-03-16", "PRESENT"],
      ["2044-03-23", "ABSENT"],
    ],
  );
  assert.equal(attendance.progress.percent, 0.75);
  assert.deepEqual(attendance.months, [{ month: "2044-03", heldSessions: 4, percent: 0.75 }]);
});

void it("leaves out lessons from before the stage started and calls not yet confirmed", async () => {
  const id = await idOf("Ana Attend");
  await db.pedagogicalProgress.updateMany({
    where: { enrollment: { studentId: id } },
    data: { startDate: new Date("2044-03-09") },
  });
  await db.classSession.updateMany({
    where: { class: { internalCode: CLASS_A_CODE }, date: new Date("2044-03-16") },
    data: { attendanceConfirmedAt: null, attendanceConfirmedById: null },
  });
  const { stages } = await caller().students.pedagogyCards({ id });
  assert.deepEqual(
    stages[0]!.attendance.lessons.map(({ date }) => date),
    ["2044-03-09", "2044-03-23"],
  );
  assert.equal(stages[0]!.attendance.progress.percent, 0.5);
});

void it("shows the class average only with four graded classmates and never their grades", async () => {
  await grade(await idOf("Ana Attend"), 90);
  await grade(await idOf("Bruno Low"), 50);
  await grade(await joinClass("Joana Extra"), 60);
  await grade(await joinClass("Karina Extra"), 70);
  const early = await cardsOf("Ana Attend");
  const few = early.stages[0]!.grades;
  assert.equal(few.average, 90);
  assert.equal(few.classAverage, null);
  assert.equal(few.withoutClass, "FEW_CLASSMATES");

  await grade(await joinClass("Lucas Extra"), 80);
  const cards = await cardsOf("Ana Attend");
  const { grades } = cards.stages[0]!;
  // (90 + 50 + 60 + 70 + 80) / 5
  assert.equal(grades.classAverage, 70);
  assert.equal(grades.withoutClass, null);
  assert.deepEqual(
    grades.competences.find((row) => row.competence === "ORAL"),
    {
      competence: "ORAL",
      blockOne: 90,
      blockTwo: null,
      recovery: null,
      value: 90,
      classAverage: 70,
    },
  );
});

void it("does not count a classmate who has left the class", async () => {
  await grade(await idOf("Ana Attend"), 90);
  await grade(await idOf("Bruno Low"), 50);
  for (const suffix of ["Joana Extra", "Karina Extra", "Lucas Extra"])
    await grade(await joinClass(suffix), 70);
  const bruno = await idOf("Bruno Low");
  await db.$transaction(async (transaction) => {
    await transaction.pedagogicalProgress.updateMany({
      where: { enrollment: { studentId: bruno } },
      data: { endDate: new Date("2044-04-01"), endReason: "DROPPED" },
    });
    await transaction.enrollment.updateMany({
      where: { studentId: bruno },
      data: { exitDate: new Date("2044-04-01"), exitReason: "DROPPED" },
    });
  });
  const cards = await cardsOf("Ana Attend");
  const { grades } = cards.stages[0]!;
  assert.equal(grades.classAverage, null);
  assert.equal(grades.withoutClass, "FEW_CLASSMATES");
});

void it("answers empty cards before the first lesson, and no stage without an enrollment", async () => {
  const cards = await cardsOf("Carla NoData");
  const { attendance, grades } = cards.stages[0]!;
  assert.equal(attendance.progress.percent, null);
  assert.deepEqual(attendance.lessons, []);
  assert.deepEqual(attendance.months, []);
  assert.equal(grades.average, null);
  assert.equal(grades.withoutClass, null);
  const unenrolled = await cardsOf("Davi NoClass");
  assert.deepEqual(unenrolled.stages, []);
});
