import assert from "node:assert/strict";
import { after, before, beforeEach, it } from "node:test";
import { db, type Prisma } from "@lazuli/db";
import {
  ADMIN,
  TEACHER,
  TEST_PREFIX,
  caller,
  cleanDashboardDatabase,
  ensureDashboardUsers,
  seedClass,
  seedDashboardCatalog,
  seedStudent,
} from "../support/dashboard-test-support.js";

// 2084.1 (from the catalog) is running; 2084.2 has not started.
const now = new Date("2084-04-01T15:00:00Z");
const forecast = (
  at = now,
): ReturnType<ReturnType<typeof caller>["dashboard"]["continuityForecast"]> =>
  caller(ADMIN, at).dashboard.continuityForecast();
const seeded = { stage: "", classId: "", next: "", current: "" };
let sequence = 0;

type Answer = Partial<
  Pick<
    Prisma.SemesterPlacementUncheckedCreateInput,
    | "continuity"
    | "continuityReason"
    | "exitRiskActive"
    | "declinedAt"
    | "declinedReason"
    | "publishedAt"
    | "mode"
  >
>;
const stays: Answer = { continuity: "UNDECIDED", continuityReason: "Disse que fica" };
const leaves: Answer = { declinedAt: now, declinedReason: "Mudou de cidade" };

/** A student of the current semester with one place in the next for each answer. */
async function coming(...answers: Answer[]): Promise<{ places: string[]; enrollmentId: string }> {
  const studentId = await seedStudent({ suffix: `Previsão ${++sequence}`, createdAt: now });
  const enrollment = await db.enrollment.create({
    data: {
      studentId,
      classId: seeded.classId,
      entryDate: new Date("2084-02-01"),
      progressRecords: { create: { stageId: seeded.stage, startDate: new Date("2084-02-01") } },
    },
    include: { progressRecords: true },
  });
  const places: string[] = [];
  for (const answer of answers) {
    const place = await db.semesterPlacement.create({
      data: {
        semesterId: seeded.next,
        studentId,
        mode: "ADVANCE",
        sourceEnrollmentId: enrollment.id,
        sourceProgressId: enrollment.progressRecords[0]!.id,
        recordedById: ADMIN.id,
        ...answer,
      },
    });
    places.push(place.id);
  }
  return { places, enrollmentId: enrollment.id };
}

async function entering(answer: Answer = {}): Promise<void> {
  const studentId = await seedStudent({ suffix: `Novo ${++sequence}`, createdAt: now });
  await db.semesterPlacement.create({
    data: {
      semesterId: seeded.next,
      studentId,
      mode: "ENTRY",
      recordedById: ADMIN.id,
      ...answer,
    },
  });
}

async function clearPlaces(): Promise<void> {
  const student = { fullName: { startsWith: TEST_PREFIX } };
  await db.semesterPlacement.deleteMany({ where: { student } });
  await db.enrollmentAction.deleteMany({ where: { enrollment: { student } } });
  await db.$transaction([
    db.pedagogicalProgress.deleteMany({ where: { enrollment: { student } } }),
    db.enrollment.deleteMany({ where: { student } }),
  ]);
}

before(async () => {
  await clearPlaces();
  await cleanDashboardDatabase();
  await ensureDashboardUsers();
  const catalog = await seedDashboardCatalog();
  seeded.stage = catalog.stageId;
  seeded.current = catalog.semesterId;
  const next = await db.period.create({
    data: {
      name: TEST_PREFIX + "2084.2",
      startDate: new Date("2084-07-01"),
      endDate: new Date("2084-12-20"),
    },
  });
  seeded.next = next.id;
  seeded.classId = await seedClass({
    code: "Previsao",
    teacherId: TEACHER.id,
    semesterId: seeded.current,
    stageId: seeded.stage,
  });
});
beforeEach(clearPlaces);
after(async () => {
  await clearPlaces();
  await cleanDashboardDatabase();
});

void it("names the next semester without counts while it has no plan", async () => {
  assert.deepEqual(await forecast(), {
    current: { id: seeded.current, period: TEST_PREFIX + "2084.1" },
    next: { id: seeded.next, period: TEST_PREFIX + "2084.2", start: "2084-07-01" },
    counts: null,
  });
});

void it("adds up to the base, with undecided apart and new students outside it", async () => {
  await coming(stays);
  await coming({ continuity: "CHANGE", continuityReason: "Quer a turma da noite" });
  await coming({ publishedAt: now });
  await coming(leaves);
  await coming({});
  // A risk of leaving has a reason too, and is neither an answer to stay nor an exit.
  await coming({ continuity: "LEAVING", continuityReason: "Pensa em sair" });
  await entering();
  await entering(leaves);
  const { counts } = await forecast();
  assert.deepEqual(counts, { base: 6, staying: 3, leaving: 1, undecided: 2, entrants: 1 });
  assert.equal(counts.staying + counts.leaving + counts.undecided, counts.base);
});

void it("counts a student with two places once, undecided when the answers differ", async () => {
  await coming(stays, stays);
  await coming(leaves, leaves);
  await coming(stays, leaves);
  await coming(stays, {});
  assert.deepEqual((await forecast()).counts, {
    base: 4,
    staying: 1,
    leaving: 1,
    undecided: 2,
    entrants: 0,
  });
});

void it("follows the plan as it changes: an exit recorded, undone and answered again", async () => {
  const { places } = await coming({});
  const update = async (data: Answer): Promise<[number, number, number]> => {
    await db.semesterPlacement.update({ where: { id: places[0]! }, data });
    const { counts } = await forecast();
    return [counts!.staying, counts!.leaving, counts!.undecided];
  };
  assert.deepEqual(await update(leaves), [0, 1, 0]);
  assert.deepEqual(await update({ declinedAt: null, declinedReason: null }), [0, 0, 1]);
  assert.deepEqual(await update(stays), [1, 0, 0]);
});

void it("keeps a student among those continuing when the class is published", async () => {
  const { places, enrollmentId } = await coming(stays);
  const expected = { base: 1, staying: 1, leaving: 0, undecided: 0, entrants: 0 };
  assert.deepEqual((await forecast()).counts, expected);
  // Publishing clears the answer and creates the enrollment of the next semester.
  const place = await db.semesterPlacement.findUniqueOrThrow({ where: { id: places[0]! } });
  const ended = new Date("2084-06-30");
  await db.$transaction([
    db.pedagogicalProgress.updateMany({
      where: { enrollmentId },
      data: { endDate: ended, endReason: "TRANSFERRED" },
    }),
    db.enrollment.update({
      where: { id: enrollmentId },
      data: { exitDate: ended, exitReason: "TRANSFERRED" },
    }),
  ]);
  const classId = await seedClass({
    code: "Publicada",
    teacherId: TEACHER.id,
    semesterId: seeded.next,
    stageId: seeded.stage,
  });
  const enrollment = await db.enrollment.create({
    data: {
      studentId: place.studentId,
      classId,
      entryDate: new Date("2084-07-01"),
      progressRecords: { create: { stageId: seeded.stage, startDate: new Date("2084-07-01") } },
    },
  });
  await db.semesterPlacement.update({
    where: { id: place.id },
    data: { publishedAt: now, enrollmentId: enrollment.id, continuityReason: null },
  });
  assert.deepEqual((await forecast()).counts, expected);
});

void it("stops forecasting a semester once it starts", async () => {
  await coming(stays);
  const started = await forecast(new Date("2084-07-01T15:00:00Z"));
  assert.equal(started.current?.id, seeded.next);
  assert.deepEqual([started.next, started.counts], [null, null]);
});
