import assert from "node:assert/strict";
import type { School } from "./registration-backfill.js";

export type Saved = {
  registrations: { id: string; endsOn: Date | null; risk: boolean }[];
  links: { registrationId: string; enrollmentId: string }[];
  contracts: { id: string; registrationId: string | null }[];
};
export async function savedOf({ database }: School, studentId: string): Promise<Saved> {
  const id = { id: "asc" } as const;
  return {
    registrations: await database.registration.findMany({
      where: { studentId, deletedAt: null },
      select: {
        id: true,
        startsOn: true,
        endsOn: true,
        endedOn: true,
        risk: true,
        renewedFromId: true,
        backfillReason: true,
      },
      orderBy: id,
    }),
    links: await database.registrationEnrollment.findMany({
      where: { registration: { studentId, deletedAt: null } },
      select: { registrationId: true, enrollmentId: true, backfillReason: true },
      orderBy: [{ registrationId: "asc" }, { enrollmentId: "asc" }],
    }),
    contracts: await database.contract.findMany({
      where: { studentId, deletedAt: null },
      select: { id: true, registrationId: true },
      orderBy: id,
    }),
  };
}

/** What the path left is what the script makes of the same contracts and classes from nothing. */
export async function asFromScratch(school: School, studentId: string): Promise<Saved> {
  const { database } = school;
  const page = await school.page(studentId);
  const left = await savedOf(school, studentId);
  await database.registrationEnrollment.deleteMany({ where: { registration: { studentId } } });
  await database.contract.updateMany({ where: { studentId }, data: { registrationId: null } });
  await database.registration.updateMany({ where: { studentId }, data: { renewedFromId: null } });
  await database.registration.deleteMany({ where: { studentId } });
  assert.notEqual(school.script("--write").code, 1);
  assert.deepEqual(left, await savedOf(school, studentId));
  assert.deepEqual(page, await school.page(studentId));
  return left;
}
