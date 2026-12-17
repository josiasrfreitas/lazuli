import { randomUUID } from "node:crypto";
import type { TestContext } from "node:test";
import { db } from "@lazuli/db";
import { timeStringToDate } from "../../src/classes/time.js";
import {
  cleanEnrollmentFixtures,
  createRegularClassFor,
  ensureTeacherFor,
  seedTwoStageCatalogFor,
} from "../support/enrollment/fixtures.js";

export async function commercialClass(
  test: TestContext,
  key: string,
): Promise<{
  classId: string;
  slotId: string;
  teacherId: string;
  substituteId: string;
  stageId: string;
  prefix: string;
}> {
  const prefix = "Assistant " + key + " ";
  const config = {
    prefix,
    catalogKey: key + "_line",
    catalogKeyPrefix: key + "_",
    teacherId: randomUUID(),
    teacherName: prefix + "Teacher",
    teacherEmail: key + "@example.test",
    semesterName: prefix + "2071.1",
    semesterStart: "2071-02-01",
    semesterEnd: "2071-06-30",
  };
  await ensureTeacherFor(config);
  const substituteId = randomUUID();
  await db.user.create({
    data: {
      id: substituteId,
      name: prefix + "Substitute",
      email: substituteId + "@example.test",
      role: "TEACHER",
      isEnabled: true,
    },
  });
  const catalog = await seedTwoStageCatalogFor(config);
  const group = await createRegularClassFor(config, {
    code: "Monday",
    sharedStageId: catalog.firstStageId,
    semesterId: catalog.semesterId,
  });
  const classId = group.id;
  test.after(async () => {
    await db.entryVisit.deleteMany({ where: { classId } });
    await db.admissionCandidate.deleteMany({ where: { fullName: { startsWith: prefix } } });
    await db.classSubstitution.deleteMany({ where: { classId } });
    await db.stagePlan.deleteMany({ where: { classId } });
    await cleanEnrollmentFixtures(config);
    await db.user.delete({ where: { id: substituteId } });
  });
  const slot = await db.classScheduleSlot.create({
    data: {
      classId,
      weekday: "MONDAY",
      startTime: timeStringToDate("14:00"),
      endTime: timeStringToDate("15:00"),
    },
  });
  return {
    classId,
    slotId: slot.id,
    teacherId: config.teacherId,
    substituteId,
    stageId: catalog.firstStageId,
    prefix,
  };
}
