import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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
async function countsNow(): Promise<Awaited<ReturnType<typeof forecast>>["counts"]> {
  const { counts } = await forecast();
  return counts;
}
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
    | "exitReasonCode"
    | "publishedAt"
    | "mode"
    | "createdAt"
    | "semesterId"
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
  await db.semesterPlacementRevision.deleteMany({ where: { placement: { student } } });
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
  assert.deepEqual(await countsNow(), {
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
  assert.deepEqual(await countsNow(), expected);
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
  assert.deepEqual(await countsNow(), expected);
});

void it("stops forecasting a semester once it starts", async () => {
  await coming(stays);
  const started = await forecast(new Date("2084-07-01T15:00:00Z"));
  assert.equal(started.current?.id, seeded.next);
  assert.deepEqual([started.next, started.counts], [null, null]);
});

const reasonsNow = (): ReturnType<ReturnType<typeof caller>["dashboard"]["exitReasons"]> =>
  caller(ADMIN, now).dashboard.exitReasons();
async function leavingNow(): Promise<Awaited<ReturnType<typeof reasonsNow>>["leaving"]> {
  const { leaving } = await reasonsNow();
  return leaving;
}
const none = { total: 0, reasons: [] };

async function event(
  placementId: string,
  { day, ...data }: Partial<Prisma.SemesterPlacementEventUncheckedCreateInput> & { day: number },
): Promise<void> {
  await db.semesterPlacementEvent.create({
    data: {
      id: randomUUID(),
      placementId,
      recordedById: ADMIN.id,
      kind: "RISK",
      narrative: "Conversa com a equipe",
      createdAt: new Date(Date.UTC(2084, 2, day)),
      ...data,
    },
  });
}

void it("has answers without any reason, and no reason to show", async () => {
  await coming(stays);
  const counts = await countsNow();
  assert.equal(counts?.staying, 1);
  assert.deepEqual(await reasonsNow(), { semesterId: seeded.next, leaving: none, atRisk: none });
});

void it("counts a student once, by the latest reason, and never both as leaving and at risk", async () => {
  const twice = await coming({ ...leaves, exitRiskActive: true });
  await event(twice.places[0]!, { day: 1, riskReason: "DISINTEREST" });
  await event(twice.places[0]!, { day: 2, riskReason: "FINANCIAL" });
  // Free text that names a cause is not a structured reason.
  await coming({ ...leaves, declinedReason: "Saiu por causa do preço" });
  const risk = await coming({ exitRiskActive: true });
  await event(risk.places[0]!, { day: 1, riskReason: "SCHEDULE_CONFLICT" });
  await coming({ continuity: "LEAVING", continuityReason: "Pensa em sair" });
  const result = await reasonsNow();
  assert.deepEqual(result.leaving, {
    total: 2,
    reasons: [
      { reason: "FINANCIAL", students: 1 },
      { reason: null, students: 1 },
    ],
  });
  assert.deepEqual(result.atRisk, {
    total: 2,
    reasons: [
      { reason: "SCHEDULE_CONFLICT", students: 1 },
      { reason: null, students: 1 },
    ],
  });
});

void it("prefers the latest structured exit over risks across tracks", async () => {
  const { places } = await coming(
    { ...leaves, declinedAt: new Date("2084-03-01"), exitReasonCode: "DISINTEREST" },
    { ...leaves, declinedAt: new Date("2084-03-02"), exitReasonCode: "FINANCIAL" },
  );
  await event(places[0]!, { day: 1, riskReason: "SCHEDULE_CONFLICT" });
  assert.deepEqual(await leavingNow(), one("FINANCIAL"));
});

void it("does not explain an exit by a risk resolved before it", async () => {
  const { places } = await coming(leaves);
  await event(places[0]!, { day: 1, riskReason: "FINANCIAL" });
  await event(places[0]!, { day: 2, kind: "REVIEW", reassessment: "RESOLVED" });
  assert.deepEqual(await leavingNow(), {
    total: 1,
    reasons: [{ reason: null, students: 1 }],
  });
});

const march = (day: number): Date => new Date(Date.UTC(2084, 2, day));
const atRisk = { exitRiskActive: true };
async function riskNow(): Promise<Awaited<ReturnType<typeof reasonsNow>>["atRisk"]> {
  const { atRisk: group } = await reasonsNow();
  return group;
}
const one = (reason: "FINANCIAL" | "DISINTEREST" | null): Awaited<ReturnType<typeof riskNow>> => ({
  total: 1,
  reasons: [{ reason, students: 1 }],
});
/** A place in each semester, the next one prepared on day 5 with the risk open at the time. */
async function prepared(inherited: Answer): Promise<[string, string]> {
  const { places } = await coming(
    { semesterId: seeded.current, createdAt: march(1), ...inherited },
    { createdAt: march(5), ...inherited },
  );
  await db.semesterPlacementRevision.create({
    data: {
      placementId: places[1]!,
      recordedById: ADMIN.id,
      version: 1,
      action: "INHERITED",
      snapshot: {
        exitRiskActive: inherited.exitRiskActive ?? false,
        continuity: inherited.continuity ?? "UNDECIDED",
      },
    },
  });
  return [places[0]!, places[1]!];
}
async function resolve(placementId: string, day: number): Promise<void> {
  await event(placementId, { day, kind: "REVIEW", reassessment: "RESOLVED" });
  await db.semesterPlacement.update({
    where: { id: placementId },
    data: { exitRiskActive: false },
  });
}

void it("keeps the current risk when an independent future proposal resolves its own risk", async () => {
  const { places } = await coming(
    { semesterId: seeded.current, createdAt: march(1), ...atRisk },
    { createdAt: march(5) },
  );
  const [old, next] = [places[0]!, places[1]!];
  await event(old, { day: 2, riskReason: "FINANCIAL" });
  await db.semesterPlacementRevision.create({
    data: {
      placementId: next,
      recordedById: ADMIN.id,
      version: 1,
      action: "PROPOSED",
      snapshot: { exitRiskActive: false, continuity: "UNDECIDED" },
    },
  });
  await event(next, { day: 6, riskReason: "DISINTEREST" });
  await db.semesterPlacement.update({ where: { id: next }, data: atRisk });
  assert.deepEqual(await riskNow(), one("DISINTEREST"));
  await resolve(next, 7);
  assert.deepEqual(await riskNow(), one("FINANCIAL"));
});

void it("counts a risk recorded in the current semester after preparing the next", async () => {
  const [old] = await prepared({});
  assert.deepEqual(await riskNow(), none);
  await event(old, { day: 6, riskReason: "FINANCIAL" });
  await db.semesterPlacement.update({ where: { id: old }, data: atRisk });
  assert.deepEqual(await riskNow(), one("FINANCIAL"));
  await resolve(old, 7);
  assert.deepEqual(await riskNow(), none);
});

for (const [semester, resolved] of [
  ["current", 0],
  ["next", 1],
] as const)
  void it(`closes an inherited risk resolved in the ${semester} semester`, async () => {
    const places = await prepared(atRisk);
    await event(places[0], { day: 2, riskReason: "FINANCIAL" });
    assert.deepEqual(await riskNow(), one("FINANCIAL"));
    await resolve(places[resolved], 6);
    assert.deepEqual(await riskNow(), none);
  });

void it("keeps a risk raised again after the inherited one was resolved", async () => {
  const [old, next] = await prepared(atRisk);
  await event(old, { day: 2, riskReason: "FINANCIAL" });
  await resolve(next, 6);
  await event(old, { day: 7, riskReason: "DISINTEREST" });
  assert.deepEqual(await riskNow(), one("DISINTEREST"));
});

void it("closes an inherited possible exit withdrawn in the next semester", async () => {
  const [, next] = await prepared({ continuity: "LEAVING", continuityReason: "Pensa em sair" });
  assert.deepEqual(await riskNow(), one(null));
  const revision = { placementId: next, recordedById: ADMIN.id };
  await db.semesterPlacementRevision.createMany({
    data: [
      { ...revision, version: 2, action: "CONTINUITY", snapshot: { continuity: "UNDECIDED" } },
    ],
  });
  await db.semesterPlacement.update({ where: { id: next }, data: stays });
  assert.deepEqual(await riskNow(), none);
});

void it("keeps the reason of one place when the risk of another is resolved", async () => {
  const { places } = await coming(atRisk, atRisk);
  await event(places[0]!, { day: 1, riskReason: "FINANCIAL" });
  await event(places[1]!, { day: 2, riskReason: "DISINTEREST" });
  await resolve(places[1]!, 3);
  assert.deepEqual(await riskNow(), one("FINANCIAL"));
});

void it("reads exits from the enrollments when there is no plan for the next semester", async () => {
  const left = await coming();
  await db.$transaction([
    db.pedagogicalProgress.updateMany({
      where: { enrollmentId: left.enrollmentId },
      data: { endDate: new Date("2084-03-10"), endReason: "DROPPED" },
    }),
    db.enrollment.update({
      where: { id: left.enrollmentId },
      data: { exitDate: new Date("2084-03-10"), exitReason: "DROPPED" },
    }),
  ]);
  const scheduled = await coming();
  await db.enrollmentAction.create({
    data: {
      enrollmentId: scheduled.enrollmentId,
      kind: "EXIT",
      status: "SCHEDULED",
      effectiveDate: new Date("2084-05-01"),
      recordedById: ADMIN.id,
    },
  });
  await coming();
  assert.equal(await countsNow(), null);
  assert.deepEqual(await leavingNow(), { total: 2, reasons: [{ reason: null, students: 2 }] });
});
