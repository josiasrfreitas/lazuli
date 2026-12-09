import assert from "node:assert/strict";
import { after, beforeEach, it } from "node:test";
import { createCaller, type StaffUser } from "@lazuli/api";
import { db } from "@lazuli/db";
import { missingPlans } from "../../src/stage-planning/auto-plans.js";
import { readPlanningPending } from "../../src/dashboard/home-planning.js";
import {
  cleanEnrollmentFixtures,
  createPersonalizedClassFor,
  createRegularClassFor,
  createStudentFor,
  ENROLLMENT_ADMIN_ID,
  ensureTeacherFor,
  seedTwoStageCatalogFor,
} from "../support/enrollment/fixtures.js";

const config = {
  prefix: "AutoPlan181 ",
  catalogKey: "autoplan181",
  catalogKeyPrefix: "autoplan181",
  teacherId: "00000000-0000-0000-0000-000000001810",
  teacherEmail: "autoplan181@example.com",
  teacherName: "AutoPlan Teacher",
  semesterName: "AutoPlan181 2076.1",
  semesterStart: "2076-02-01",
  semesterEnd: "2076-06-30",
};
const admin: StaffUser = {
  id: ENROLLMENT_ADMIN_ID,
  role: "ADMIN",
  name: "Coordenação",
  email: "admin@example.com",
  isEnabled: true,
};
const NOW = new Date("2076-02-15T15:00:00Z");
const byClass = (left: { classId: string }, right: { classId: string }): number =>
  left.classId.localeCompare(right.classId);

async function clean(): Promise<void> {
  const stage = { name: { startsWith: config.prefix } };
  await db.pedagogicalProgress.updateMany({
    where: { stagePlan: { stage } },
    data: { stagePlanId: null },
  });
  await db.stagePlan.deleteMany({ where: { stage } });
  await cleanEnrollmentFixtures(config);
}
beforeEach(clean);
after(async () => {
  await clean();
  await db.$disconnect();
});

void it("finds every current attempt without a schedule and lists stages missing a program", async () => {
  await ensureTeacherFor(config);
  const catalog = await seedTwoStageCatalogFor(config);
  const caller = createCaller({ db, staffUser: admin, now: NOW });
  const ppt = await createPersonalizedClassFor(config, {
    code: "P",
    semesterId: catalog.semesterId,
  });
  const regular = await createRegularClassFor(config, {
    code: "R",
    semesterId: catalog.semesterId,
    sharedStageId: catalog.firstStageId,
  });
  const ana = await createStudentFor(config, { suffix: "Ana" });
  const bia = await createStudentFor(config, { suffix: "Bia" });
  const individual = await caller.enrollment.create({
    studentId: ana.id,
    classId: ppt.id,
    stageId: catalog.firstStageId,
  });
  await caller.enrollment.create({ studentId: bia.id, classId: regular.id });

  const ours = (rows: Awaited<ReturnType<typeof missingPlans>>): typeof rows =>
    rows.filter((row) => row.classId === ppt.id || row.classId === regular.id);
  // PPT needs one plan per attempt; Regular needs one plan for the whole class.
  assert.deepEqual(
    ours(await missingPlans(db, NOW)).toSorted(byClass),
    [
      { classId: ppt.id, progressId: individual.progress.id },
      { classId: regular.id, progressId: null },
    ].toSorted(byClass),
  );

  const pending = await readPlanningPending(db, { skip: 0, take: 500, now: NOW });
  const stage = await db.stage.findUniqueOrThrow({ where: { id: catalog.firstStageId } });
  const missing = pending.items.filter((item) => item.title.startsWith(stage.name));
  assert.deepEqual(missing.map((item) => [item.title, item.detail]).toSorted(), [
    [`${stage.name} · PPT`, "Programação não importada · 1 aluno sem cronograma"],
    [`${stage.name} · Regular`, "Programação não importada · 1 aluno sem cronograma"],
  ]);

  const window = { plannedStartOn: new Date("2076-02-15"), plannedEndOn: new Date("2076-06-20") };
  const own = await db.stagePlan.create({
    data: { studentId: ana.id, stageId: stage.id, createdById: admin.id, ...window },
  });
  await db.pedagogicalProgress.update({
    where: { id: individual.progress.id },
    data: { stagePlanId: own.id },
  });
  await db.stagePlan.create({
    data: { classId: regular.id, stageId: stage.id, createdById: admin.id, ...window },
  });
  assert.deepEqual(ours(await missingPlans(db, NOW)), []);
  // Students already served by a schedule leave the missing-program pending.
  const served = await readPlanningPending(db, { skip: 0, take: 500, now: NOW });
  assert.deepEqual(
    served.items.filter((item) => item.title.startsWith(stage.name)),
    [],
  );
});
